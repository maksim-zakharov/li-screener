/** Строка тикера площадки для нормализации PerpDex. */
export interface PerpDexTickerInfo {
  /** Рынок / монета */
  symbol?: string
  /** Сырой символ HL */
  rawSymbol?: string
  lastPrice?: number | string
  last?: number | string
  markPrice?: number | string
  fundingRate?: number | string
  funding_rate?: number | string
  lastFundingRate?: number | string
  fundingNextTimeMs?: number | string
  nextFundingTime?: number | string
  fundingNextTime?: number | string
  nextFundingTimeMs?: number | string
  fundingIntervalHours?: number | string
  funding_interval_hours?: number | string
  fundingIntervalMinutes?: number | string
  funding_interval_minutes?: number | string
  fundingRateIntervalMin?: number | string
  fundingIntervalSeconds?: number | string
  funding_interval_s?: number | string
  interval_seconds?: number | string
  volume24hUsdt?: number | string
  quoteVolume?: number | string
  dayNtlVlm?: number | string
}

/** Нога арбитража CEX/DEX. */
export interface PerpDexArbLeg {
  /** Ключ биржи (`Hyperliquid`, `Aster`, `EDGEX`) */
  exchange: string
  /** Last / mark */
  last: number
  /** QuoteSymbol для графика/стакана */
  quoteSymbol?: string
  /** Оборот 24ч USDT */
  volume24hUsdt?: number
}

/** Пара арбитража PerpDex. */
export interface PerpDexArbPair {
  /** Базовый тикер */
  ticker: string
  /** Левая нога */
  left: PerpDexArbLeg
  /** Правая нога */
  right: PerpDexArbLeg
  /** left.last / right.last */
  ratio: number
}

/** Сортировка списка. */
export const SortType = {
  Funding: 'funding',
  Spread: 'spread',
} as const

/** Значение сортировки списка. */
export type SortType = (typeof SortType)[keyof typeof SortType]

/** Запись карты фандинга. */
export interface FundingMapEntry {
  /** Ставка, доля за период */
  rate: number
  /** Время строкой (не используется) */
  nextFundingTime: string | null
  /** Следующий фандинг, unix ms */
  nextFundingTimeMs: number | null
  /** Период ставки, часы */
  intervalHours: number | null
}

/** Обогащённая пара для карточки. */
export interface EnrichedArbDisplay extends PerpDexArbPair {
  spread: number
  funding: number
  sellExchange: PerpDexArbLeg
  buyExchange: PerpDexArbLeg
  sellFunding: number | undefined
  sellFundingTime: string | null | undefined
  sellFundingTimeMs: number | null | undefined
  buyFunding: number | undefined
  buyFundingTime: string | null | undefined
  buyFundingTimeMs: number | null | undefined
  isSelected: boolean
}
