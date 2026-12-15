/** Участник FUTOI. */
export type OiScreenerParticipant = 'fiz' | 'yur'

/** Сторона: покупки = long, продажи = short. */
export type OiScreenerSide = 'buy' | 'sell'

/** Актив валютной сетки. */
export type OiScreenerAsset = 'SI' | 'CNY'

/** Слот карточки скринера. */
export interface OiScreenerSlot {
  /** Стабильный id */
  id: string
  /** Актив */
  asset: OiScreenerAsset
  /** Подпись: Доллар / Юань */
  label: string
  /** Эмодзи-флаг */
  flag: string
  /** Физ / Юр */
  participant: OiScreenerParticipant
  /** Покупки / Продажи */
  side: OiScreenerSide
  /** Тикер Alor/FUTOI */
  symbol: string
}

/** Период окна истории, дни. */
export type OiScreenerPeriodDays = 1 | 2 | 3

/** Дефолтные тикеры фронт-месяца. */
export const OI_SCREENER_SI_SYMBOL = 'SI-3.27'
export const OI_SCREENER_CNY_SYMBOL = 'CNY-3.27'

/**
 * 8 окон как на скрине: Доллар/Юань × Юр/Физ × Покупки/Продажи.
 */
export const OI_SCREENER_DEFAULT_SLOTS: readonly OiScreenerSlot[] = [
  {
    id: 'si-yur-buy',
    asset: 'SI',
    label: 'Доллар',
    flag: '🇺🇸',
    participant: 'yur',
    side: 'buy',
    symbol: OI_SCREENER_SI_SYMBOL,
  },
  {
    id: 'si-yur-sell',
    asset: 'SI',
    label: 'Доллар',
    flag: '🇺🇸',
    participant: 'yur',
    side: 'sell',
    symbol: OI_SCREENER_SI_SYMBOL,
  },
  {
    id: 'cny-yur-buy',
    asset: 'CNY',
    label: 'Юань',
    flag: '🇨🇳',
    participant: 'yur',
    side: 'buy',
    symbol: OI_SCREENER_CNY_SYMBOL,
  },
  {
    id: 'cny-yur-sell',
    asset: 'CNY',
    label: 'Юань',
    flag: '🇨🇳',
    participant: 'yur',
    side: 'sell',
    symbol: OI_SCREENER_CNY_SYMBOL,
  },
  {
    id: 'si-fiz-buy',
    asset: 'SI',
    label: 'Доллар',
    flag: '🇺🇸',
    participant: 'fiz',
    side: 'buy',
    symbol: OI_SCREENER_SI_SYMBOL,
  },
  {
    id: 'si-fiz-sell',
    asset: 'SI',
    label: 'Доллар',
    flag: '🇺🇸',
    participant: 'fiz',
    side: 'sell',
    symbol: OI_SCREENER_SI_SYMBOL,
  },
  {
    id: 'cny-fiz-buy',
    asset: 'CNY',
    label: 'Юань',
    flag: '🇨🇳',
    participant: 'fiz',
    side: 'buy',
    symbol: OI_SCREENER_CNY_SYMBOL,
  },
  {
    id: 'cny-fiz-sell',
    asset: 'CNY',
    label: 'Юань',
    flag: '🇨🇳',
    participant: 'fiz',
    side: 'sell',
    symbol: OI_SCREENER_CNY_SYMBOL,
  },
]

/** Подпись участника. */
export function oiScreenerParticipantLabel(participant: OiScreenerParticipant): string {
  return participant === 'fiz' ? 'Физ' : 'Юр'
}

/** Подпись стороны. */
export function oiScreenerSideLabel(side: OiScreenerSide): string {
  return side === 'buy' ? 'Покупки' : 'Продажи'
}
