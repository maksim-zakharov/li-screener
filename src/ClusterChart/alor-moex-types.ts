/**
 * Нормализованная публичная сделка MOEX (alltrades).
 */
export interface AlorMoexAlltrade {
  id?: number | string
  price: number
  qty: number
  side: 'buy' | 'sell'
  timestamp: number
  existing?: boolean
}

/** TWAP-паттерн с alor-server (не используется в li-screener). */
export interface AlorServerTwapPattern {
  symbol: string
  volume: number
  side: 'buy' | 'sell' | string
  intervalMs: number
  count: number
  startTime: number
  lastTime: number
  active: boolean
}

/** Крупный объём (size) с alor-server — для L/S (опционально). */
export interface AlorServerSizeHit {
  symbol: string
  timeMs: number
  side: 'buy' | 'sell' | string
  qty: number
  minPrice?: number
  maxPrice?: number
  printCount?: number
  /** Число принтов в бакете */
  count?: number
}