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
  /**
   * Открытый интерес после сделки (фьючерсы FORTS).
   * У акций обычно `0` / отсутствует.
   */
  oi?: number
}

/** TWAP-паттерн с alor-server. */
export interface AlorServerTwapPattern {
  /** Тикер */
  symbol: string
  /** Объём */
  volume: number
  /** Сторона */
  side: 'buy' | 'sell' | string
  /** Интервал клипа, ms */
  intervalMs: number
  /** Число клипов */
  count: number
  /** Старт, ms */
  startTime: number
  /** Последний удар, ms */
  lastTime: number
  /** Жива ли серия */
  active: boolean
}

/** Крупный объём (size) с alor-server. */
export interface AlorServerSizeHit {
  /** Тикер */
  symbol: string
  /** Начало бакета, ms */
  timeMs: number
  /** Сторона агрессора */
  side: 'buy' | 'sell' | string
  /** Суммарный объём */
  qty: number
  /** Мин. цена */
  minPrice?: number
  /** Макс. цена */
  maxPrice?: number
  /** Число принтов */
  printCount?: number
  /** Число принтов в бакете */
  count?: number
}

/** Снимок TWAP + sizes за день. */
export interface AlorServerTwapsSnapshot {
  /** День YYYY-MM-DD MSK */
  day: string
  /** Паттерны TWAP */
  items: AlorServerTwapPattern[]
  /** Крупные объёмы за день */
  sizes?: AlorServerSizeHit[]
}

/** Инкремент TWAP по тикеру. */
export interface AlorServerTwapUpdate {
  /** День */
  day: string
  /** Тикер */
  symbol: string
  /** Актуальные TWAP по тикеру */
  items: AlorServerTwapPattern[]
}

/** Инкремент sizes по тикеру. */
export interface AlorServerSizeUpdate {
  /** День */
  day: string
  /** Тикер */
  symbol: string
  /** Новые sizes */
  items: AlorServerSizeHit[]
}
