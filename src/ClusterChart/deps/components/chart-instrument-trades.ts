/** Сделка инструмента для chart marks (заглушка). */
export interface ChartInstrumentTrade {
  /** Unix sec */
  time: number
  /** Цена */
  price: number
  /** Объём */
  qty: number
  /** Сторона */
  side: 'buy' | 'sell'
}

/** Привязка времени к resolution (заглушка — без сетки TV). */
export function snapTradeTimeToResolution(timeSec: number, _resolutionSec: number): number {
  return timeSec
}