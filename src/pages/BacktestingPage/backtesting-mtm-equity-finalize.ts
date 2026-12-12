// @ts-nocheck
import type { FundingHistoryItem } from '@/api/pump-api';

import { calcBacktestingVenueDepositsRub } from './backtesting-deposit';
import { BACKTESTING_PROP_LEVERAGE_DEFAULT } from './backtesting-leg-buying-power';
import {
  buildBacktestMtmEquitySeries,
  calcBacktestingEquityDrawdownMetrics,
  type BacktestingEquityDrawdownMetrics,
} from './backtesting-mtm-equity';
import { applyMoexPayoutDeduction } from './backtesting-payout';
import type { BacktestAlignedBar, BacktestOrder, BacktestStoredMtmEquity } from './backtesting-types';

/** Параметры финализации MTM-эквити (воркер) */
export interface BuildBacktestStoredMtmEquityParams {
  /** Выровненные бары с legCloses */
  alignedBars: BacktestAlignedBar[];
  /** Заявки */
  orders: BacktestOrder[];
  /** Ноги пары */
  legs: { symbol: string }[];
  /** Контракты по символам */
  contractsBySymbol: Record<string, number>;
  /** ГО ISS */
  legInitialMargins?: Record<string, number>;
  /** Live-объём 1 лота MOEX в ₽ (акции / фьючи) */
  legVolumes?: Record<string, number>;
  /** Фандинг *RUBF */
  legFundingHistories?: Record<string, FundingHistoryItem[]>;
  /** Плечо пропа */
  propLeverage?: number;
  /** Payout MOEX, % */
  payoutPercent?: number;
}

/**
 * Полный расчёт MTM-эквити + депозит + payout + просадка.
 * Вызывать в Worker (пока legCloses ещё есть).
 */
export function buildBacktestStoredMtmEquity(
  params: BuildBacktestStoredMtmEquityParams,
): BacktestStoredMtmEquity {
  const propLeverage = params.propLeverage ?? BACKTESTING_PROP_LEVERAGE_DEFAULT;
  const payoutPercent = params.payoutPercent ?? 0;
  const live =
    params.legInitialMargins != null || params.legVolumes != null
      ? {
          ...(params.legInitialMargins != null
            ? { moexInitialMarginRubBySymbol: params.legInitialMargins }
            : {}),
          ...(params.legVolumes != null ? { moexVolumeRubBySymbol: params.legVolumes } : {}),
        }
      : null;

  const deposits = calcBacktestingVenueDepositsRub(
    params.legs,
    params.contractsBySymbol,
    live,
    propLeverage,
  );

  const raw = buildBacktestMtmEquitySeries({
    alignedBars: params.alignedBars,
    orders: params.orders,
    moexDepositRub: 0,
    forexDepositRub: 0,
    legFundingHistories: params.legFundingHistories,
    legInitialMargins: params.legInitialMargins,
  });

  const includeForex = deposits.forexRub > 0 || raw.includeForex;

  return finalizeBacktestStoredMtmEquityFromPnl({
    pnlPoints: raw.points.map((point) => ({
      time: point.time,
      label: point.label,
      moexPnl: point.moexEquity,
      forexPnl: point.forexEquity,
    })),
    includeForex,
    moexDepositRub: deposits.moexRub,
    forexDepositRub: deposits.forexRub,
    payoutPercent,
  });
}

/** Собрать display-точки и просадку из сырого PnL (после merge сегментов) */
export function finalizeBacktestStoredMtmEquityFromPnl(params: {
  /** Сырой PnL по свечам */
  pnlPoints: Array<{
    time: number;
    label: string;
    moexPnl: number;
    forexPnl: number | null;
  }>;
  /** Показывать Forex */
  includeForex: boolean;
  /** Депозит MOEX */
  moexDepositRub: number;
  /** Депозит Forex */
  forexDepositRub: number;
  /** Payout MOEX, % */
  payoutPercent: number;
}): BacktestStoredMtmEquity {
  const points = params.pnlPoints.map((point) => {
    const moexNet = applyMoexPayoutDeduction(point.moexPnl, params.payoutPercent).moexPnlNet;
    return {
      time: point.time,
      label: point.label,
      moexPnl: point.moexPnl,
      forexPnl: point.forexPnl,
      moexEquity: params.moexDepositRub + moexNet,
      forexEquity:
        params.includeForex ? params.forexDepositRub + (point.forexPnl ?? 0) : null,
    };
  });

  const drawdownSeries = points.map((point) => ({
    time: point.time,
    equity:
      params.includeForex && point.forexEquity != null
        ? point.moexEquity + point.forexEquity
        : point.moexEquity,
  }));

  const drawdown: BacktestingEquityDrawdownMetrics = calcBacktestingEquityDrawdownMetrics(
    drawdownSeries,
    params.moexDepositRub + (params.includeForex ? params.forexDepositRub : 0),
  );

  return {
    includeForex: params.includeForex,
    moexDepositRub: params.moexDepositRub,
    forexDepositRub: params.forexDepositRub,
    points,
    drawdown,
  };
}
