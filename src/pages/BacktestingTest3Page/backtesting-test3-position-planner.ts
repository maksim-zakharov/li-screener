// @ts-nocheck
/** Сторона планируемой позиции */
export type BacktestingTest3PositionSide = 'long' | 'short';

/** Масштаб PnL MOEX: minstep / pricestep из Alor Security */
export interface BacktestingTest3MoexPnlScale {
  /** Минимальный шаг цены (minstep) */
  priceStep: number;
  /** Стоимость одного шага в ₽ на 1 лот (pricestep) */
  stepPrice: number;
}

/** Входные параметры расчёта позиции */
export interface BacktestingTest3PositionPlanInput {
  /** Long / Short */
  side: BacktestingTest3PositionSide;
  /** Цена входа (текущая) */
  entryPrice: number;
  /** Take-profit */
  takeProfitPrice: number;
  /** Stop-loss */
  stopLossPrice: number;
  /** Риск на сделку, ₽ */
  riskRub: number;
  /** Минимальный RR */
  minRr: number;
  /** Масштаб из API; null — лоты неизвестны */
  pnlScale: BacktestingTest3MoexPnlScale | null;
}

/** Результат расчёта потенциальной позиции */
export interface BacktestingTest3PositionPlan {
  /** Геометрия SL/TP соответствует стороне */
  geometryValid: boolean;
  /** Расстояние до стопа (цена) */
  riskDist: number;
  /** Расстояние до тейка (цена) */
  rewardDist: number;
  /** Risk/Reward */
  rr: number | null;
  /** RR ниже порога */
  rrBelowMin: boolean;
  /** Предлагаемые лоты; null — нет scale */
  lots: number | null;
  /** Потенциальный убыток, ₽ (задаётся риском) */
  lossRub: number;
  /** Потенциальный профит, ₽; null — нет scale / лотов */
  profitRub: number | null;
}

/** Оффсет SL от входа по умолчанию, доля цены */
export const BACKTESTING_TEST3_PLANNER_DEFAULT_SL_PCT = 0.003;

/** Оффсет TP от входа по умолчанию, доля цены (≈ RR 2) */
export const BACKTESTING_TEST3_PLANNER_DEFAULT_TP_PCT = 0.006;

/** Риск по умолчанию, ₽ */
export const BACKTESTING_TEST3_PLANNER_DEFAULT_RISK_RUB = 500;

/** Мин. RR по умолчанию */
export const BACKTESTING_TEST3_PLANNER_DEFAULT_MIN_RR = 2;

/**
 * Парсит minstep / pricestep из ответа Alor Security (format=Simple).
 * Fallback: pricestep ≈ lotsize × minstep (валюта CETS без явного pricestep).
 */
export function parseMoexPnlScaleFromSecurity(row: Record<string, unknown> | null | undefined): BacktestingTest3MoexPnlScale | null {
  if (row == null) {
    return null;
  }
  const minstepRaw = row.minstep ?? row.minStep;
  const pricestepRaw = row.pricestep ?? row.stepPrice;
  const lotsizeRaw = row.lotsize ?? row.lotSize;
  const priceStep = typeof minstepRaw === 'number' ? minstepRaw : Number.parseFloat(String(minstepRaw ?? ''));
  let stepPrice = typeof pricestepRaw === 'number' ? pricestepRaw : Number.parseFloat(String(pricestepRaw ?? ''));
  const lotsize = typeof lotsizeRaw === 'number' ? lotsizeRaw : Number.parseFloat(String(lotsizeRaw ?? ''));

  if (!Number.isFinite(priceStep) || priceStep <= 0) {
    return null;
  }
  if (!Number.isFinite(stepPrice) || stepPrice <= 0) {
    if (Number.isFinite(lotsize) && lotsize > 0) {
      stepPrice = lotsize * priceStep;
    } else {
      return null;
    }
  }
  return { priceStep, stepPrice };
}

/**
 * Проверяет, что SL/TP стоят по нужную сторону от входа.
 */
export function isPositionGeometryValid(
  side: BacktestingTest3PositionSide,
  entryPrice: number,
  takeProfitPrice: number,
  stopLossPrice: number,
): boolean {
  if (![entryPrice, takeProfitPrice, stopLossPrice].every((v) => Number.isFinite(v) && v > 0)) {
    return false;
  }
  if (side === 'long') {
    return stopLossPrice < entryPrice && entryPrice < takeProfitPrice;
  }
  return takeProfitPrice < entryPrice && entryPrice < stopLossPrice;
}

/**
 * Дефолтные TP/SL относительно входа (RR ≈ 2).
 */
export function initDefaultPositionLevels(
  entryPrice: number,
  side: BacktestingTest3PositionSide,
  slPct: number = BACKTESTING_TEST3_PLANNER_DEFAULT_SL_PCT,
  tpPct: number = BACKTESTING_TEST3_PLANNER_DEFAULT_TP_PCT,
): { takeProfitPrice: number; stopLossPrice: number } | null {
  if (!Number.isFinite(entryPrice) || entryPrice <= 0) {
    return null;
  }
  const slOff = entryPrice * slPct;
  const tpOff = entryPrice * tpPct;
  if (!(slOff > 0) || !(tpOff > 0)) {
    return null;
  }
  if (side === 'long') {
    return {
      stopLossPrice: entryPrice - slOff,
      takeProfitPrice: entryPrice + tpOff,
    };
  }
  return {
    stopLossPrice: entryPrice + slOff,
    takeProfitPrice: entryPrice - tpOff,
  };
}

/**
 * PnL в ₽ на заданную Δцены и число лотов (как в дневнике).
 */
export function calcMoexPnlRub(
  priceDiff: number,
  lots: number,
  scale: BacktestingTest3MoexPnlScale,
): number | null {
  if (!Number.isFinite(priceDiff) || !Number.isFinite(lots) || lots < 0) {
    return null;
  }
  if (!(scale.priceStep > 0) || !(scale.stepPrice > 0)) {
    return null;
  }
  return (priceDiff / scale.priceStep) * scale.stepPrice * lots;
}

/**
 * Считает лоты, профит, RR по риску и уровням.
 */
export function computePositionPlan(input: BacktestingTest3PositionPlanInput): BacktestingTest3PositionPlan {
  const { side, entryPrice, takeProfitPrice, stopLossPrice, riskRub, minRr, pnlScale } = input;
  const geometryValid = isPositionGeometryValid(side, entryPrice, takeProfitPrice, stopLossPrice);
  const riskDist = Math.abs(entryPrice - stopLossPrice);
  const rewardDist = Math.abs(takeProfitPrice - entryPrice);
  const rr = riskDist > 0 && Number.isFinite(rewardDist) ? rewardDist / riskDist : null;
  const rrBelowMin = rr != null && Number.isFinite(minRr) && minRr > 0 ? rr < minRr : false;
  const lossRub = Number.isFinite(riskRub) && riskRub > 0 ? riskRub : 0;

  if (!geometryValid || !(riskDist > 0) || !(lossRub > 0) || pnlScale == null) {
    return {
      geometryValid,
      riskDist,
      rewardDist,
      rr,
      rrBelowMin,
      lots: null,
      lossRub,
      profitRub: null,
    };
  }

  const lossPerLot = calcMoexPnlRub(riskDist, 1, pnlScale);
  if (lossPerLot == null || !(lossPerLot > 0)) {
    return {
      geometryValid,
      riskDist,
      rewardDist,
      rr,
      rrBelowMin,
      lots: null,
      lossRub,
      profitRub: null,
    };
  }

  const lots = Math.floor(lossRub / lossPerLot);
  const profitRub = lots > 0 ? calcMoexPnlRub(rewardDist, lots, pnlScale) : 0;

  return {
    geometryValid,
    riskDist,
    rewardDist,
    rr,
    rrBelowMin,
    lots: Math.max(0, lots),
    lossRub,
    profitRub: profitRub != null && Number.isFinite(profitRub) ? profitRub : null,
  };
}

/** Префикс ключа localStorage для настроек калькулятора по тикеру */
export const BACKTESTING_TEST3_PLANNER_STORAGE_PREFIX = 'backtestingTest3PositionPlanner:';

/** Сохранённые настройки калькулятора позиции (на тикер) */
export interface BacktestingTest3PositionPlannerStoredState {
  /** Калькулятор включён */
  enabled: boolean;
  /** Long / Short */
  side: BacktestingTest3PositionSide;
  /** Риск, ₽ */
  riskRub: number;
  /** Мин. RR */
  minRr: number;
  /** Take-profit */
  takeProfitPrice: number | null;
  /** Stop-loss */
  stopLossPrice: number | null;
}

/** Ключ localStorage для тикера */
export function backtestingTest3PlannerStorageKey(ticker: string): string {
  return `${BACKTESTING_TEST3_PLANNER_STORAGE_PREFIX}${ticker.replace(/^MOEX:/i, '').trim().toUpperCase()}`;
}

/**
 * Читает настройки калькулятора из localStorage.
 */
export function readPositionPlannerStoredState(ticker: string): BacktestingTest3PositionPlannerStoredState | null {
  try {
    const raw = localStorage.getItem(backtestingTest3PlannerStorageKey(ticker));
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<BacktestingTest3PositionPlannerStoredState>;
    const side: BacktestingTest3PositionSide = parsed.side === 'short' ? 'short' : 'long';
    const riskRub =
      typeof parsed.riskRub === 'number' && Number.isFinite(parsed.riskRub) && parsed.riskRub > 0
        ? parsed.riskRub
        : BACKTESTING_TEST3_PLANNER_DEFAULT_RISK_RUB;
    const minRr =
      typeof parsed.minRr === 'number' && Number.isFinite(parsed.minRr) && parsed.minRr > 0
        ? parsed.minRr
        : BACKTESTING_TEST3_PLANNER_DEFAULT_MIN_RR;
    const takeProfitPrice =
      typeof parsed.takeProfitPrice === 'number' && Number.isFinite(parsed.takeProfitPrice) && parsed.takeProfitPrice > 0
        ? parsed.takeProfitPrice
        : null;
    const stopLossPrice =
      typeof parsed.stopLossPrice === 'number' && Number.isFinite(parsed.stopLossPrice) && parsed.stopLossPrice > 0
        ? parsed.stopLossPrice
        : null;
    return {
      enabled: parsed.enabled === true,
      side,
      riskRub,
      minRr,
      takeProfitPrice,
      stopLossPrice,
    };
  } catch {
    return null;
  }
}

/**
 * Сохраняет настройки калькулятора в localStorage.
 */
export function persistPositionPlannerStoredState(
  ticker: string,
  state: BacktestingTest3PositionPlannerStoredState,
): void {
  try {
    localStorage.setItem(backtestingTest3PlannerStorageKey(ticker), JSON.stringify(state));
  } catch {
    // quota / private mode — игнорируем
  }
}
