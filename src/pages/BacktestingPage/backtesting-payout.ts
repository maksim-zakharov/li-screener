// @ts-nocheck
import type { BacktestPosition } from './backtesting-types';
import { getBacktestingLegAmountKey, isBacktestingUsdHedgeLeg } from './backtesting-config';

/** Минимальный Payout MOEX, % */
export const BACKTESTING_MOEX_PAYOUT_MIN_PERCENT = 5;

/** Максимальный Payout MOEX, % */
export const BACKTESTING_MOEX_PAYOUT_MAX_PERCENT = 20;

/** Payout MOEX по умолчанию, % */
export const BACKTESTING_MOEX_PAYOUT_DEFAULT_PERCENT = 10;

/** Разбивка PnL по MOEX и Forex */
export interface BacktestPnlBreakdown {
  /** Сумма PnL ног _xp */
  forexPnl: number;
  /** Сумма PnL MOEX-ног до payout и комиссии */
  moexPnlGross: number;
  /** Суммарная комиссия MOEX по позициям, ₽ */
  moexCommission: number;
}

/** PnL MOEX после вычета payout */
export interface BacktestMoexPayoutAdjustment {
  /** MOEX PnL до payout (после комиссии) */
  moexPnlGross: number;
  /** Payout, % */
  payoutPercent: number;
  /** Вычтенная сумма payout */
  payoutDeduction: number;
  /** MOEX PnL после payout */
  moexPnlNet: number;
}

/** Итоговый PnL с учётом payout на MOEX */
export interface BacktestTotalPnlWithPayout extends BacktestPnlBreakdown, BacktestMoexPayoutAdjustment {
  /** Forex + MOEX нетто */
  totalPnl: number;
}

/** Нормализует payout в диапазон 5–20 % */
export function normalizeBacktestingMoexPayoutPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return BACKTESTING_MOEX_PAYOUT_DEFAULT_PERCENT;
  }
  return Math.min(BACKTESTING_MOEX_PAYOUT_MAX_PERCENT, Math.max(BACKTESTING_MOEX_PAYOUT_MIN_PERCENT, Math.round(value)));
}

function getPositionMoexCommission(position: BacktestPosition): number {
  return position.moexCommission ?? 0;
}

/** Фильтр ног для PnL: одна, несколько или все (null/пусто). */
export type BacktestingPnlLegFilter = string | readonly string[] | null | undefined;

/**
 * Нормализует фильтр ног: null = все ноги, иначе уникальный список ключей.
 */
export function normalizeBacktestingPnlLegKeys(filter: BacktestingPnlLegFilter): string[] | null {
  if (filter == null) {
    return null;
  }
  if (typeof filter === 'string') {
    const trimmed = filter.trim();
    return trimmed === '' ? null : [trimmed];
  }
  const keys = [...new Set(filter.map((key) => key.trim()).filter((key) => key !== ''))];
  return keys.length === 0 ? null : keys;
}

/** true, если символ ноги попадает в фильтр (null = все) */
function isSymbolInPnlLegFilter(symbol: string, keys: string[] | null): boolean {
  if (keys == null) {
    return true;
  }
  return keys.includes(getBacktestingLegAmountKey(symbol));
}

/** Суммирует PnL по Forex и MOEX ногам с учётом комиссии MOEX */
export function calcBacktestPnlBreakdown(
  positions: BacktestPosition[],
  legAmountKey?: BacktestingPnlLegFilter,
): BacktestPnlBreakdown {
  const keys = normalizeBacktestingPnlLegKeys(legAmountKey);
  let forexPnl = 0;
  let moexPnlGross = 0;
  let moexCommission = 0;

  for (const position of positions) {
    for (const [symbol, legPnl] of Object.entries(position.legPnl)) {
      if (!isSymbolInPnlLegFilter(symbol, keys)) {
        continue;
      }
      if (isBacktestingUsdHedgeLeg(symbol)) {
        forexPnl += legPnl;
      } else {
        moexPnlGross += legPnl;
      }
    }

    /** Комиссия позициионная — только в режиме «все ноги» */
    if (keys == null) {
      moexCommission += getPositionMoexCommission(position);
    }
  }

  return {
    forexPnl,
    moexPnlGross: moexPnlGross - moexCommission,
    moexCommission,
  };
}

/** Вычитает payout (% от MOEX PnL) из результата спреда на MOEX */
export function applyMoexPayoutDeduction(moexPnlGross: number, payoutPercent: number): BacktestMoexPayoutAdjustment {
  const normalizedPercent = normalizeBacktestingMoexPayoutPercent(payoutPercent);
  const payoutDeduction = moexPnlGross * (normalizedPercent / 100);
  const moexPnlNet = moexPnlGross - payoutDeduction;

  return {
    moexPnlGross,
    payoutPercent: normalizedPercent,
    payoutDeduction,
    moexPnlNet,
  };
}

/** Итоговый PnL: Forex + MOEX после payout */
export function calcBacktestTotalPnlWithPayout(
  positions: BacktestPosition[],
  payoutPercent: number,
  legAmountKey?: BacktestingPnlLegFilter,
): BacktestTotalPnlWithPayout {
  const { forexPnl, moexPnlGross, moexCommission } = calcBacktestPnlBreakdown(positions, legAmountKey);
  const payout = applyMoexPayoutDeduction(moexPnlGross, payoutPercent);

  return {
    forexPnl,
    moexCommission,
    ...payout,
    totalPnl: forexPnl + payout.moexPnlNet,
  };
}

/** PnL одной позиции по MOEX и Forex */
export interface BacktestPositionPnlBreakdown {
  /** PnL Forex-ног */
  forexPnl: number;
  /** PnL MOEX-ног до payout (после комиссии) */
  moexPnlGross: number;
  /** Комиссия MOEX по позиции, ₽ */
  moexCommission: number;
  /** PnL MOEX-ног после payout */
  moexPnlNet: number;
  /** Forex + MOEX нетто (с РЕПО и комиссией) */
  totalPnl: number;
}

/** Gross / Net PnL позиции для таблицы */
export interface BacktestPositionGrossNetPnl {
  /** Без РЕПО и комиссии, до payout (база для % payout) */
  grossPnl: number;
  /** Gross − payout + РЕПО − комиссия */
  netPnl: number;
  /** Payout % от Gross (MOEX без РЕПО/комиссии), ₽ */
  grossPayoutDeduction: number;
  /** Нормализованный % payout */
  payoutPercent: number;
}

/**
 * Payout берётся только от Gross (цена+фандинг+своп, без РЕПО и комиссии).
 * Net = Gross − payout + РЕПО − комиссия.
 */
export function calcBacktestPositionGrossNetPnl(
  positionPnl: BacktestPositionPnlBreakdown,
  repoPnl: number,
  payoutPercent: number,
): BacktestPositionGrossNetPnl {
  const repo = Number.isFinite(repoPnl) ? repoPnl : 0;
  const moexRawWithRepo = positionPnl.moexPnlGross + positionPnl.moexCommission;
  const moexGrossBeforePayout = moexRawWithRepo - repo;
  const grossPayout = applyMoexPayoutDeduction(moexGrossBeforePayout, payoutPercent);

  return {
    grossPnl: positionPnl.forexPnl + moexGrossBeforePayout,
    netPnl:
      positionPnl.forexPnl + grossPayout.moexPnlNet + repo - positionPnl.moexCommission,
    grossPayoutDeduction: grossPayout.payoutDeduction,
    payoutPercent: grossPayout.payoutPercent,
  };
}

/** Разбивка PnL позиции с учётом payout на MOEX */
export function calcBacktestPositionPnlBreakdown(
  position: BacktestPosition,
  payoutPercent: number,
  legAmountKey?: BacktestingPnlLegFilter,
): BacktestPositionPnlBreakdown {
  const keys = normalizeBacktestingPnlLegKeys(legAmountKey);
  let forexPnl = 0;
  let moexRaw = 0;

  for (const [symbol, legPnl] of Object.entries(position.legPnl)) {
    if (!isSymbolInPnlLegFilter(symbol, keys)) {
      continue;
    }
    if (isBacktestingUsdHedgeLeg(symbol)) {
      forexPnl += legPnl;
    } else {
      moexRaw += legPnl;
    }
  }

  const moexCommission = keys == null ? getPositionMoexCommission(position) : 0;
  const moexPnlGross = moexRaw - moexCommission;
  const moexPnlNet = applyMoexPayoutDeduction(moexPnlGross, payoutPercent).moexPnlNet;

  return {
    forexPnl,
    moexPnlGross,
    moexCommission,
    moexPnlNet,
    totalPnl: forexPnl + moexPnlNet,
  };
}

/** PnL одной закрытой позиции с учётом payout на MOEX-ногах */
export function calcBacktestPositionNetPnl(position: BacktestPosition, payoutPercent: number): number {
  if (position.isOpen || position.exitTime == null) {
    return 0;
  }

  return calcBacktestPositionPnlBreakdown(position, payoutPercent).totalPnl;
}

/**
 * Сырой PnL ноги позиции по ключу объёма (SI / CNY / USDCNH_xp),
 * суммируя все символы с этим ключом (в т.ч. разные кварталы).
 */
export function sumBacktestPositionLegPnlByAmountKey(position: BacktestPosition, legAmountKey: string): number {
  let sum = 0;
  for (const [symbol, legPnl] of Object.entries(position.legPnl)) {
    if (getBacktestingLegAmountKey(symbol) === legAmountKey) {
      sum += legPnl;
    }
  }
  return sum;
}

/**
 * PnL одной ноги: для MOEX — с payout, без позициионной комиссии; forex — как есть.
 */
export function calcBacktestPositionTradePnlForLegKey(
  position: BacktestPosition,
  payoutPercent: number,
  legAmountKey: string,
): number {
  const raw = sumBacktestPositionLegPnlByAmountKey(position, legAmountKey);
  if (isBacktestingUsdHedgeLeg(legAmountKey)) {
    return raw;
  }
  return applyMoexPayoutDeduction(raw, payoutPercent).moexPnlNet;
}

/**
 * PnL сделки: все ноги или сумма выбранных (для MOEX — с payout, без позициионной комиссии).
 */
export function calcBacktestPositionTradePnl(
  position: BacktestPosition,
  payoutPercent: number,
  legAmountKey?: BacktestingPnlLegFilter,
): number {
  if (position.isOpen || position.exitTime == null) {
    return 0;
  }

  const keys = normalizeBacktestingPnlLegKeys(legAmountKey);
  if (keys == null) {
    return calcBacktestPositionNetPnl(position, payoutPercent);
  }

  let sum = 0;
  for (const key of keys) {
    sum += calcBacktestPositionTradePnlForLegKey(position, payoutPercent, key);
  }
  return sum;
}

/** Уникальные ключи ног из позиций (для селекта) */
export function collectBacktestingLegAmountKeys(positions: BacktestPosition[]): string[] {
  const keys = new Set<string>();
  for (const position of positions) {
    for (const symbol of Object.keys(position.legPnl)) {
      keys.add(getBacktestingLegAmountKey(symbol));
    }
  }
  return [...keys].sort((left, right) => left.localeCompare(right));
}
