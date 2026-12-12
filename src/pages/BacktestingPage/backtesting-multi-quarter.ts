// @ts-nocheck
import dayjs from 'dayjs';

import i18n from '../../i18n/i18n';
import {
  buildBacktestingPairFromTemplate,
  getBacktestingLegAmountKey,
  getBacktestingPairTemplateById,
  getBacktestingAllContractsQuartersOldestFirst,
  isBacktestingQuarterlyTemplate,
  isBacktestingSpotTemplate,
  type BacktestingPairConfig,
} from './backtesting-config';
import { fetchBacktestingData } from './backtesting-data';
import type { BacktestRunParams } from './backtesting-engine';
import { runBacktestInWorker } from './backtesting-worker-client';
import {
  resolveBacktestingQuarterDateRange,
  resolveBacktestingSpotAllContractsDateRange,
  resolveBacktestingSpotQuarterDateRange,
} from './backtesting-quarter-range';
import type {
  BacktestAlignedBar,
  BacktestContractChangeMarker,
  BacktestLoadProgress,
  BacktestLoadedData,
  BacktestOrder,
  BacktestPosition,
  BacktestQuarterSegmentSummary,
  BacktestResult,
} from './backtesting-types';
import { buildBacktestingLegEngineVolumes } from './backtesting-leg-buying-power';
import type { BacktestingLiveLegNotionals } from './backtesting-live-leg-notionals';
import { finalizeBacktestStoredMtmEquityFromPnl } from './backtesting-mtm-equity-finalize';
import { calcBacktestTotalPnlWithPayout, type BacktestingPnlLegFilter } from './backtesting-payout';
import { buildBacktestCarryPnlByPositionId } from './backtesting-position-carry';
import type { DataService } from '@/api/common/data.service';
import type { BacktestingTimeframe } from './backtesting-config';
import type { FundingHistoryItem } from '@/api/pump-api';

export { toChartLoadedData } from './backtesting-result-slim';

/** Детализация PnL по одному квартальному сегменту */
export interface BacktestSegmentDetailRow extends BacktestQuarterSegmentSummary {
  /** PnL MOEX после payout, ₽ */
  moexPnlNet: number;
  /** PnL Forex (_xp), ₽ */
  forexPnl: number;
  /** Свопы Forex, ₽ */
  swapPnl: number;
  /** Комиссия MOEX, ₽ */
  moexCommission: number;
}

/** Строит строки сводки по контрактам с разбивкой PnL */
export function buildBacktestSegmentDetailRows(
  segments: BacktestQuarterSegmentSummary[],
  positions: BacktestPosition[],
  orders: BacktestOrder[],
  legFundingHistories: Record<string, FundingHistoryItem[]>,
  payoutPercent: number,
  legAmountKey?: BacktestingPnlLegFilter,
): BacktestSegmentDetailRow[] {
  const carryByPositionId = buildBacktestCarryPnlByPositionId(
    positions,
    orders,
    legFundingHistories,
    legAmountKey,
    {},
  );

  return segments.map((segment) => {
    const segmentPositions = positions.filter((position) => position.contractQuarter === segment.quarter);
    const pnl = calcBacktestTotalPnlWithPayout(segmentPositions, payoutPercent, legAmountKey);
    let swapPnl = 0;

    for (const position of segmentPositions) {
      swapPnl += carryByPositionId.get(position.id)?.swapPnl ?? 0;
    }

    return {
      ...segment,
      positionCount: segmentPositions.length,
      moexPnlNet: pnl.moexPnlNet,
      forexPnl: pnl.forexPnl,
      swapPnl,
      moexCommission: pnl.moexCommission,
      totalPnl: pnl.totalPnl,
    };
  });
}

/** Сегмент бэктеста по одному квартальному контракту */
export interface BacktestQuarterSegment {
  /** Квартал (например 6.26) */
  quarter: string;
  /** Пара с конкретными контрактами */
  pair: BacktestingPairConfig;
  /** Результат сегмента */
  result: BacktestResult;
}

/** Сводный результат по всем кварталам */
export type BacktestMultiQuarterResult = BacktestResult;

interface RunBacktestQuarterSegmentOptions {
  /** Сервис данных */
  dataService: DataService;
  /** Шаблон пары */
  pairTemplateId: string;
  /** Квартал */
  quarter: string;
  /** Таймфрейм */
  timeframe: BacktestingTimeframe;
  /** Параметры движка */
  runParams: Omit<BacktestRunParams, 'legs' | 'legAmounts'>;
  /** Контракты по ключам ног (SI, CNY, …) */
  contractsByTemplateKey: Record<string, number>;
  /** Live-номиналы HL/MOEX с биржи (без хардкода) */
  live?: BacktestingLiveLegNotionals | null;
}

function prefixQuarterId(quarter: string, id: string): string {
  const suffix = quarter.replace('.', '-');
  return `${suffix}:${id}`;
}

/** Добавляет метку контракта к id позиций и заявок */
export function prefixBacktestResultIds(result: BacktestResult, quarter: string): BacktestResult {
  const positionIdMap = new Map<string, string>();

  for (const position of result.positions) {
    positionIdMap.set(position.id, prefixQuarterId(quarter, position.id));
  }

  const orders: BacktestOrder[] = result.orders.map((order) => ({
    ...order,
    id: prefixQuarterId(quarter, order.id),
    positionId: positionIdMap.get(order.positionId) ?? prefixQuarterId(quarter, order.positionId),
  }));

  const positions: BacktestPosition[] = result.positions.map((position) => ({
    ...position,
    id: positionIdMap.get(position.id) ?? prefixQuarterId(quarter, position.id),
    contractQuarter: quarter,
  }));

  return {
    ...result,
    orders,
    positions,
  };
}

/** Склеивает MTM-серии кварталов со смещением PnL и финализирует эквити/просадку */
function mergeBacktestMtmEquitySeries(
  segments: BacktestQuarterSegment[],
  payoutPercent: number,
): BacktestResult['mtmEquity'] | undefined {
  const pnlPoints: Array<{
    time: number;
    label: string;
    moexPnl: number;
    forexPnl: number | null;
  }> = [];
  let moexOffset = 0;
  let forexOffset = 0;
  let includeForex = false;
  let moexDepositRub = 0;
  let forexDepositRub = 0;

  for (const segment of segments) {
    const series = segment.result.mtmEquity;
    if (series == null) {
      continue;
    }
    includeForex = includeForex || series.includeForex;
    moexDepositRub = series.moexDepositRub;
    forexDepositRub = series.forexDepositRub;
    for (const point of series.points) {
      pnlPoints.push({
        time: point.time,
        label: point.label,
        moexPnl: point.moexPnl + moexOffset,
        forexPnl:
          point.forexPnl != null || includeForex ? (point.forexPnl ?? 0) + forexOffset : null,
      });
    }
    const last = series.points[series.points.length - 1];
    if (last != null) {
      moexOffset += last.moexPnl;
      forexOffset += last.forexPnl ?? 0;
    }
  }

  if (pnlPoints.length === 0) {
    return undefined;
  }

  return finalizeBacktestStoredMtmEquityFromPnl({
    pnlPoints,
    includeForex,
    moexDepositRub,
    forexDepositRub,
    payoutPercent,
  });
}

/** Объединяет результаты сегментов в один итог */
export function mergeBacktestQuarterResults(
  segments: BacktestQuarterSegment[],
  payoutPercent: number = 0,
): BacktestMultiQuarterResult {
  const orders: BacktestOrder[] = [];
  const positions: BacktestPosition[] = [];
  let totalPnl = 0;
  const alignedBarSegments: BacktestAlignedBar[][] = [];
  const alignedBars: BacktestAlignedBar[] = [];
  const contractChanges: BacktestContractChangeMarker[] = [];

  for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex += 1) {
    const segment = segments[segmentIndex]!;
    const prefixed = prefixBacktestResultIds(segment.result, segment.quarter);
    orders.push(...prefixed.orders);
    positions.push(...prefixed.positions);
    totalPnl += prefixed.totalPnl;

    const segmentBars =
      prefixed.data.alignedBarSegments != null && prefixed.data.alignedBarSegments.length > 0
        ? prefixed.data.alignedBarSegments
        : prefixed.data.alignedBars.length > 0
          ? [prefixed.data.alignedBars]
          : [];

    let quarterFirstTime: number | null = null;
    for (const bars of segmentBars) {
      if (bars.length === 0) {
        continue;
      }
      if (quarterFirstTime == null) {
        quarterFirstTime = bars[0]!.time;
      }
      alignedBarSegments.push(bars);
      alignedBars.push(...bars);
    }

    if (segmentIndex > 0 && quarterFirstTime != null) {
      contractChanges.push({
        time: quarterFirstTime,
        label: segment.quarter,
      });
    }
  }

  positions.sort((left, right) => left.entryTime - right.entryTime || left.id.localeCompare(right.id));
  orders.sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
  alignedBars.sort((left, right) => left.time - right.time);

  const legFundingHistories: BacktestLoadedData['legFundingHistories'] = {};
  const legInitialMargins: Record<string, number> = {};
  for (const segment of segments) {
    Object.assign(legFundingHistories, segment.result.data.legFundingHistories);
    Object.assign(legInitialMargins, segment.result.data.legInitialMargins ?? {});
  }

  const mtmEquity = mergeBacktestMtmEquitySeries(segments, payoutPercent);

  return {
    orders,
    positions,
    totalPnl,
    data: {
      legHistories: {},
      spreadHistory: [],
      alignedBars: dedupeBacktestAlignedBarsByTime(alignedBars),
      legFundingHistories,
      ...(Object.keys(legInitialMargins).length > 0 ? { legInitialMargins } : {}),
      ...(alignedBarSegments.length > 0 ? { alignedBarSegments } : {}),
    },
    ...(mtmEquity != null ? { mtmEquity } : {}),
    segments: segments.map((segment) => ({
      quarter: segment.quarter,
      pairLabel: segment.pair.label,
      totalPnl: segment.result.totalPnl,
      positionCount: segment.result.positions.length,
    })),
    ...(contractChanges.length > 0 ? { contractChanges } : {}),
  };
}

/**
 * Убирает дубликаты time (стык кварталов): lightweight-charts требует строго возрастающий time.
 * При равном time оставляем более поздний бар (из следующего сегмента при стабильном sort).
 */
export function dedupeBacktestAlignedBarsByTime(bars: readonly BacktestAlignedBar[]): BacktestAlignedBar[] {
  if (bars.length === 0) {
    return [];
  }
  const out: BacktestAlignedBar[] = [];
  for (const bar of bars) {
    if (out.length > 0 && out[out.length - 1]!.time === bar.time) {
      out[out.length - 1] = bar;
      continue;
    }
    out.push(bar);
  }
  return out;
}

/** Контракты по символам ног пары из ключей шаблона (SI, GLDRUBF, …) */
export function buildBacktestingPairLegContracts(
  pair: BacktestingPairConfig,
  contractsByTemplateKey: Record<string, number>,
): Record<string, number> | null {
  const contractsBySymbol: Record<string, number> = {};

  for (const leg of pair.legs) {
    const amountKey = getBacktestingLegAmountKey(leg.symbol);
    const contracts = contractsByTemplateKey[amountKey];
    if (contracts == null) {
      return null;
    }
    contractsBySymbol[leg.symbol] = contracts;
  }

  return contractsBySymbol;
}

/** Строит объёмы движка для конкретной пары из контрактов шаблона (SI, CNY, …) */
export function buildBacktestingPairEngineVolumes(
  pair: BacktestingPairConfig,
  contractsByTemplateKey: Record<string, number>,
  live?: BacktestingLiveLegNotionals | null,
): Record<string, number> | null {
  const contractsBySymbol = buildBacktestingPairLegContracts(pair, contractsByTemplateKey);
  if (contractsBySymbol == null) {
    return null;
  }

  return buildBacktestingLegEngineVolumes(pair.legs, contractsBySymbol, live);
}

/** Unix-начало периода наращивания объёма из dateFrom (YYYY-MM-DD) */
export function parseBacktestingPeriodStartUnixSec(dateFrom: string): number | null {
  const from = dayjs(dateFrom, 'YYYY-MM-DD', true).startOf('day');
  return from.isValid() ? from.unix() : null;
}

/**
 * Начало периода наращивания объёма для режима «Все контракты»:
 * dateFrom самого раннего квартала (счётчик месяцев не сбрасывается на новом контракте).
 */
export async function resolveBacktestingMultiQuarterPeriodStartUnixSec(pairTemplateId: string): Promise<number | null> {
  const oldestQuarter = getBacktestingAllContractsQuartersOldestFirst(pairTemplateId)[0];
  if (!oldestQuarter) {
    return null;
  }

  const pair = buildBacktestingPairFromTemplate(pairTemplateId, oldestQuarter);
  if (pair == null) {
    return null;
  }

  const range = await resolveBacktestingQuarterDateRange(pair);
  if (range == null) {
    return null;
  }

  return parseBacktestingPeriodStartUnixSec(range.dateFrom);
}

/** Загружает данные и запускает бэктест одного квартального контракта (движок в Worker) */
export async function runBacktestQuarterSegment(options: RunBacktestQuarterSegmentOptions): Promise<BacktestQuarterSegment | null> {
  const pair = buildBacktestingPairFromTemplate(options.pairTemplateId, options.quarter);
  if (pair == null) {
    return null;
  }

  const range = await resolveBacktestingQuarterDateRange(pair);
  if (range == null) {
    return null;
  }

  const legContracts = buildBacktestingPairLegContracts(pair, options.contractsByTemplateKey);
  const legAmounts = buildBacktestingPairEngineVolumes(pair, options.contractsByTemplateKey, options.live);
  if (legContracts == null || legAmounts == null) {
    return null;
  }

  const from = dayjs(range.dateFrom, 'YYYY-MM-DD', true).startOf('day');
  const to = dayjs(range.dateTo, 'YYYY-MM-DD', true).endOf('day');
  if (!from.isValid() || !to.isValid()) {
    return null;
  }

  const loadedData = await fetchBacktestingData(options.dataService, pair, options.timeframe, from.unix(), to.unix());

  if (loadedData.alignedBars.length === 0) {
    return null;
  }

  if (options.live?.moexInitialMarginRubBySymbol != null) {
    loadedData.legInitialMargins = { ...options.live.moexInitialMarginRubBySymbol };
  }

  const slopePeriodUnixSec =
    options.runParams.slopeLevels != null
      ? { start: from.unix(), end: range.expiry.startOf('day').unix() }
      : undefined;

  const result = await runBacktestInWorker(loadedData, {
    ...options.runParams,
    legs: pair.legs,
    legAmounts,
    legContracts,
    ...(slopePeriodUnixSec != null ? { slopePeriodUnixSec } : {}),
  });

  return {
    quarter: options.quarter,
    pair,
    result,
  };
}

/**
 * Загрузка сегмента без прогона движка — чтобы fetch шёл на main,
 * а runBacktestInWorker мог стартовать параллельно со следующим fetch.
 */
async function loadBacktestQuarterSegmentData(
  options: RunBacktestQuarterSegmentOptions,
): Promise<{
  quarter: string;
  pair: BacktestingPairConfig;
  loadedData: BacktestLoadedData;
  legAmounts: Record<string, number>;
  legContracts: Record<string, number>;
  slopePeriodUnixSec?: { start: number; end: number };
} | null> {
  const pair = buildBacktestingPairFromTemplate(options.pairTemplateId, options.quarter);
  if (pair == null) {
    return null;
  }

  const range = await resolveBacktestingQuarterDateRange(pair);
  if (range == null) {
    return null;
  }

  const legContracts = buildBacktestingPairLegContracts(pair, options.contractsByTemplateKey);
  const legAmounts = buildBacktestingPairEngineVolumes(pair, options.contractsByTemplateKey, options.live);
  if (legContracts == null || legAmounts == null) {
    return null;
  }

  const from = dayjs(range.dateFrom, 'YYYY-MM-DD', true).startOf('day');
  const to = dayjs(range.dateTo, 'YYYY-MM-DD', true).endOf('day');
  if (!from.isValid() || !to.isValid()) {
    return null;
  }

  const loadedData = await fetchBacktestingData(options.dataService, pair, options.timeframe, from.unix(), to.unix());
  if (loadedData.alignedBars.length === 0) {
    return null;
  }

  if (options.live?.moexInitialMarginRubBySymbol != null) {
    loadedData.legInitialMargins = { ...options.live.moexInitialMarginRubBySymbol };
  }

  const slopePeriodUnixSec =
    options.runParams.slopeLevels != null
      ? { start: from.unix(), end: range.expiry.startOf('day').unix() }
      : undefined;

  return {
    quarter: options.quarter,
    pair,
    loadedData,
    legAmounts,
    legContracts,
    ...(slopePeriodUnixSec != null ? { slopePeriodUnixSec } : {}),
  };
}

interface RunAllQuartersOptions {
  /** Сервис данных */
  dataService: DataService;
  /** Шаблон пары */
  pairTemplateId: string;
  /** Таймфрейм */
  timeframe: BacktestingTimeframe;
  /** Параметры движка */
  runParams: Omit<BacktestRunParams, 'legs' | 'legAmounts'>;
  /** Объёмы по ключам ног */
  contractsByTemplateKey: Record<string, number>;
  /** Live-номиналы HL/MOEX с биржи (без хардкода) */
  live?: BacktestingLiveLegNotionals | null;
  /** Колбэк прогресса */
  onProgress?: (progress: BacktestLoadProgress) => void;
}

/** Прогоняет бэктест по всем квартальным контрактам шаблона (от раннего к текущему) */
export async function runBacktestAllQuarters(options: RunAllQuartersOptions): Promise<BacktestMultiQuarterResult> {
  const template = getBacktestingPairTemplateById(options.pairTemplateId);
  if (template == null) {
    throw new Error(i18n.t('backtesting.errors.allContractsOnlyQuarterly'));
  }

  if (isBacktestingSpotTemplate(template)) {
    return runBacktestSpotAllContracts(options);
  }

  if (!isBacktestingQuarterlyTemplate(template)) {
    throw new Error(i18n.t('backtesting.errors.allContractsOnlyQuarterly'));
  }

  const quarters = getBacktestingAllContractsQuartersOldestFirst(options.pairTemplateId);
  if (quarters.length === 0) {
    throw new Error(i18n.t('backtesting.errors.allContractsOnlyQuarterly'));
  }
  const periodStartUnixSec = await resolveBacktestingMultiQuarterPeriodStartUnixSec(options.pairTemplateId);
  const runParams: Omit<BacktestRunParams, 'legs' | 'legAmounts'> = {
    ...options.runParams,
    ...(periodStartUnixSec != null ? { periodStartUnixSec } : {}),
  };

  /** По одному сегменту: иначе все кварталы одновременно держат гигабайты RAM */
  const segments: BacktestQuarterSegment[] = [];

  for (let index = 0; index < quarters.length; index += 1) {
    const quarter = quarters[index]!;
    const pairPreview = buildBacktestingPairFromTemplate(options.pairTemplateId, quarter);
    const taskLabel = pairPreview?.label ?? `${options.pairTemplateId} ${quarter}`;

    options.onProgress?.({
      current: index,
      total: quarters.length,
      label: taskLabel,
      percent: Math.round((index / quarters.length) * 100),
      tasks: quarters.map((item, taskIndex) => ({
        id: item,
        label: buildBacktestingPairFromTemplate(options.pairTemplateId, item)?.label ?? item,
        status: taskIndex < index ? 'done' : taskIndex === index ? 'loading' : 'pending',
      })),
    });

    const loaded = await loadBacktestQuarterSegmentData({
      dataService: options.dataService,
      pairTemplateId: options.pairTemplateId,
      quarter,
      timeframe: options.timeframe,
      runParams,
      contractsByTemplateKey: options.contractsByTemplateKey,
      live: options.live,
    });

    if (loaded == null) {
      continue;
    }

    const result = await runBacktestInWorker(
      loaded.loadedData,
      {
        ...runParams,
        legs: loaded.pair.legs,
        legAmounts: loaded.legAmounts,
        legContracts: loaded.legContracts,
        ...(loaded.slopePeriodUnixSec != null ? { slopePeriodUnixSec: loaded.slopePeriodUnixSec } : {}),
      },
      (workerProgress) => {
        const fraction = (workerProgress.percent ?? 0) / 100;
        options.onProgress?.({
          current: index,
          total: quarters.length,
          label: taskLabel,
          percent: Math.round(((index + fraction) / quarters.length) * 100),
          tasks: quarters.map((item, taskIndex) => ({
            id: item,
            label: buildBacktestingPairFromTemplate(options.pairTemplateId, item)?.label ?? item,
            status: taskIndex < index ? 'done' : taskIndex === index ? 'loading' : 'pending',
          })),
        });
      },
    );

    segments.push({
      quarter: loaded.quarter,
      pair: loaded.pair,
      result,
    });
  }

  options.onProgress?.({
    current: quarters.length,
    total: quarters.length,
    label: i18n.t('backtesting.loadTasks.mergingResults'),
    percent: 100,
    tasks: quarters.map((item) => ({
      id: item,
      label: buildBacktestingPairFromTemplate(options.pairTemplateId, item)?.label ?? item,
      status: 'done' as const,
    })),
  });

  if (segments.length === 0) {
    throw new Error(i18n.t('backtesting.errors.noContractData'));
  }

  return mergeBacktestQuarterResults(segments, options.runParams.payoutPercent ?? 0);
}

/** Спот / *RUBF: прогон по календарным кварталам (матрица доходности как у фьючерсов) */
async function runBacktestSpotAllContracts(options: RunAllQuartersOptions): Promise<BacktestMultiQuarterResult> {
  const pair = buildBacktestingPairFromTemplate(options.pairTemplateId, '');
  if (pair == null) {
    throw new Error(i18n.t('backtesting.errors.allContractsOnlyQuarterly'));
  }

  const quarters = getBacktestingAllContractsQuartersOldestFirst(options.pairTemplateId);
  if (quarters.length === 0) {
    throw new Error(i18n.t('backtesting.errors.allContractsOnlyQuarterly'));
  }

  const overallRange = resolveBacktestingSpotAllContractsDateRange();
  const periodStartUnixSec = parseBacktestingPeriodStartUnixSec(overallRange.dateFrom);
  const runParams: Omit<BacktestRunParams, 'legs' | 'legAmounts'> = {
    ...options.runParams,
    ...(periodStartUnixSec != null ? { periodStartUnixSec } : {}),
  };

  const segments: BacktestQuarterSegment[] = [];

  for (let index = 0; index < quarters.length; index += 1) {
    const quarter = quarters[index]!;
    const taskLabel = `${pair.label} ${quarter}`;

    options.onProgress?.({
      current: index,
      total: quarters.length,
      label: taskLabel,
      percent: Math.round((index / quarters.length) * 100),
      tasks: quarters.map((item, taskIndex) => ({
        id: item,
        label: `${pair.label} ${item}`,
        status: taskIndex < index ? 'done' : taskIndex === index ? 'loading' : 'pending',
      })),
    });

    const range = resolveBacktestingSpotQuarterDateRange(quarter);
    if (range == null) {
      continue;
    }

    const legContracts = buildBacktestingPairLegContracts(pair, options.contractsByTemplateKey);
    const legAmounts = buildBacktestingPairEngineVolumes(pair, options.contractsByTemplateKey, options.live);
    if (legContracts == null || legAmounts == null) {
      continue;
    }

    const from = dayjs(range.dateFrom, 'YYYY-MM-DD', true).startOf('day');
    const to = dayjs(range.dateTo, 'YYYY-MM-DD', true).endOf('day');
    if (!from.isValid() || !to.isValid()) {
      continue;
    }

    const loadedData = await fetchBacktestingData(options.dataService, pair, options.timeframe, from.unix(), to.unix());
    if (loadedData.alignedBars.length === 0) {
      continue;
    }

    if (options.live?.moexInitialMarginRubBySymbol != null) {
      loadedData.legInitialMargins = { ...options.live.moexInitialMarginRubBySymbol };
    }

    const slopePeriodUnixSec =
      runParams.slopeLevels != null ? { start: from.unix(), end: to.startOf('day').unix() } : undefined;

    const result = await runBacktestInWorker(
      loadedData,
      {
        ...runParams,
        legs: pair.legs,
        legAmounts,
        legContracts,
        ...(slopePeriodUnixSec != null ? { slopePeriodUnixSec } : {}),
      },
      (workerProgress) => {
        const fraction = (workerProgress.percent ?? 0) / 100;
        options.onProgress?.({
          current: index,
          total: quarters.length,
          label: taskLabel,
          percent: Math.round(((index + fraction) / quarters.length) * 100),
          tasks: quarters.map((item, taskIndex) => ({
            id: item,
            label: `${pair.label} ${item}`,
            status: taskIndex < index ? 'done' : taskIndex === index ? 'loading' : 'pending',
          })),
        });
      },
    );

    segments.push({
      quarter,
      pair,
      result,
    });
  }

  options.onProgress?.({
    current: quarters.length,
    total: quarters.length,
    label: i18n.t('backtesting.loadTasks.mergingResults'),
    percent: 100,
    tasks: quarters.map((item) => ({
      id: item,
      label: `${pair.label} ${item}`,
      status: 'done' as const,
    })),
  });

  if (segments.length === 0) {
    throw new Error(i18n.t('backtesting.errors.noContractData'));
  }

  return mergeBacktestQuarterResults(segments, options.runParams.payoutPercent ?? 0);
}
