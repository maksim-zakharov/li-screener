/** Типы alor-server WS (для replay / detection UI). */

/** TWAP-паттерн. */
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
  /** Notional USDT */
  notional?: number
}

/** Айсберг-уровень. */
export interface AlorServerIceLevel {
  /** Тикер */
  symbol: string
  /** Сторона стакана */
  side: 'bid' | 'ask' | string
  /** Сырая цена */
  price: number
  /** Объём на момент появления */
  volume: number
  /** Первое появление, ms */
  appearedAtMs: number
  /** Обновление, ms */
  updatedAtMs: number
  /** Активна */
  active: boolean
  /** Notional USDT */
  notional?: number
  /** Снята, ms */
  finishedAtMs?: number | null
  /** Источник CEX density */
  venue?: string
}

/** Уровень внутри density zone. */
export interface AlorServerDensityZoneLevel {
  /** Цена */
  price: number
  /** Объём в лотах */
  volume: number
}

/** Density zone. */
export interface AlorServerDensityZone {
  /** Тикер */
  symbol: string
  /** Сторона стакана */
  side: 'bid' | 'ask' | string
  /** Нижняя цена группы */
  minPrice: number
  /** Верхняя цена группы */
  maxPrice: number
  /** Пиковая сумма объёма */
  volume: number
  /** Уровни */
  levels?: AlorServerDensityZoneLevel[] | null
  /** Первое появление, ms */
  appearedAtMs: number
  /** Обновление, ms */
  updatedAtMs: number
  /** Активна */
  active: boolean
  /** Notional USDT */
  notional?: number
  /** Снята, ms */
  finishedAtMs?: number | null
}
