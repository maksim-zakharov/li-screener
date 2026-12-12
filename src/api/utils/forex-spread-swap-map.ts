/**
 * Жёстко заданные свопы Forex (аналог фандинга) для калькулятора мульти-ног.
 * Пип — в терминах брокера; стоимость пипа в USDT на 1 полный лот.
 */
export interface ForexSwapSpec {
  /** Своп в пипсах за сутки при лонге (покупке) */
  swapLongPipsPerDay: number
  /** Своп в пипсах за сутки при шорте (продаже) */
  swapShortPipsPerDay: number
  /** Стоимость 1 пипса в USDT на 1 полный лот */
  pipValueUsdtPerLot: number
  /** Размер 1 лота в USDT (эталонный номинал для масштаба свопа и стоимости пипа) */
  lotSizeUsdt: number
}

/**
 * Своп Forex в USDT за выбранный горизонт часов при заданном направлении по ноге.
 * Доля от номинала: {@link forexSwapNotionalFraction}.
 *
 * @param isLongLeg — лонг по данной Forex-ноге (не путать с «лонг первой ноги спреда»)
 */
export function forexSwapCarryUsdt(params: {
  /** Тикер вида `EURCNH_xp` */
  forexTicker: string
  /** Лонг по данной Forex-ноге */
  isLongLeg: boolean
  /** Часы удержания */
  hours: number
  /** Номинал USDT на ногу (как в поле калькулятора) */
  notionalUsdt: number
}): number {
  const spec = FOREX_SPREAD_SWAP_MAP[params.forexTicker]
  if (!spec) {
    return 0
  }
  const pips = params.isLongLeg ? spec.swapLongPipsPerDay : spec.swapShortPipsPerDay
  const scale = params.notionalUsdt / spec.lotSizeUsdt
  const days = params.hours / 24
  return pips * spec.pipValueUsdtPerLot * scale * days
}

/**
 * Доля свопа от номинала ноги за период (например 0,00034 = 0,034%).
 * Удобно для {@link Intl.NumberFormat} со `style: 'percent'` — передать как есть в `.format(x)`.
 */
export function forexSwapNotionalFraction(params: {
  forexTicker: string
  isLongLeg: boolean
  hours: number
  notionalUsdt: number
}): number {
  const { notionalUsdt } = params
  if (!(notionalUsdt > 0) || !Number.isFinite(notionalUsdt)) {
    return NaN
  }
  return forexSwapCarryUsdt(params) / notionalUsdt
}

/** Известные свопы по тикеру `*_xp` (cTrader). Дополнять по мере необходимости. */
export const FOREX_SPREAD_SWAP_MAP: Record<string, ForexSwapSpec> = {
  USDCNH_xp: {
    swapLongPipsPerDay: 1.705,
    swapShortPipsPerDay: -9.025,
    pipValueUsdtPerLot: 1.47,
    lotSizeUsdt: 100_000,
  },
  EURCNH_xp: {
    swapLongPipsPerDay: -3,
    swapShortPipsPerDay: -3.2,
    pipValueUsdtPerLot: 1.47,
    lotSizeUsdt: 100_000,
  },
}

/** Делители цены Forex с Alor/cTrader (как на графике TradeFi). */
const FOREX_ALOR_PRICE_DIVISOR_DEFAULT = 100

const FOREX_ALOR_PRICE_DIVISOR_OVERRIDES: Record<string, number> = {
  /** cTrader: USDCNH/EURCNH уже ~6.7 / ~7.8 (без устаревшего x10 / x0.01) */
  EURCNH_xp: 1,
  EURUSD_xp: 1,
  USDCNH_xp: 1,
  XAUUSD_xp: 1000,
}

/**
 * Приводит сырую last-цену из /alor/quotes к тому же масштабу, что на графике.
 * @param ticker - Тикер вида `EURCNH_xp`
 * @param rawLast - lastPrice из ответа бэкенда
 */
export function normalizeForexAlorLastPrice(ticker: string, rawLast: number): number {
  const div = FOREX_ALOR_PRICE_DIVISOR_OVERRIDES[ticker] ?? FOREX_ALOR_PRICE_DIVISOR_DEFAULT
  if (!Number.isFinite(rawLast) || rawLast <= 0 || !Number.isFinite(div) || div === 0) {
    return NaN
  }
  return rawLast / div
}
