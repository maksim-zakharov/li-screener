import dayjs from 'dayjs'

/** Строка инструмента из GET /md/v2/Securities (Alor). */
export interface AlorMdSecurityRow {
  /** Тикер (например SI-6.26) */
  symbol: string
  /** Биржа */
  exchange?: string
  /** Дата снятия с торгов / экспирации */
  cancellation?: string
}

const MOEX_EXCHANGE = 'MOEX'

/** За сколько дней до экспирации показывать иконку в списке пар. */
export const MOEX_EXPIRY_ICON_DAYS = 7

/**
 * Проверяет, что cancellation — «бессрочная» дата (9999-12-31), без реальной экспирации.
 */
export function isPerpetualCancellation(cancellation: string): boolean {
  const datePart = cancellation.split('T')[0]?.trim() ?? ''
  return !datePart || datePart.startsWith('9999')
}

/**
 * Форматирует cancellation в дату для подсказки (DD.MM.YYYY) или null, если экспирации нет.
 */
export function formatMoexCancellationLabel(cancellation: string): string | null {
  if (!cancellation || isPerpetualCancellation(cancellation)) {
    return null
  }
  const datePart = cancellation.split('T')[0]?.trim()
  if (!datePart) {
    return null
  }
  const parsed = dayjs(datePart)
  if (!parsed.isValid()) {
    return null
  }
  return parsed.format('DD.MM.YYYY')
}

/**
 * Строит карту symbol → дата экспирации для инструментов MOEX.
 */
export function buildMoexCancellationMap(rows: AlorMdSecurityRow[]): Record<string, string> {
  const map: Record<string, string> = {}
  for (const row of rows) {
    if (!row.symbol || !row.cancellation) {
      continue
    }
    if (row.exchange && row.exchange !== MOEX_EXCHANGE) {
      continue
    }
    const label = formatMoexCancellationLabel(row.cancellation)
    if (label) {
      map[row.symbol] = label
    }
  }
  return map
}

/** Базовый URL публичного MD API Alor (без токена). */
export function buildAlorMdPublicBaseUrl(): string {
  return 'https://api.alor.ru'
}

/** URL списка фьючерсов MOEX (FORTS) для карт экспирации (публичный MD). */
export function buildMoexFortsSecuritiesUrl(): string {
  const params = new URLSearchParams({
    limit: '1000',
    sector: 'FORTS',
    exchange: 'MOEX',
  })
  return `${buildAlorMdPublicBaseUrl()}/md/v2/Securities?${params.toString()}`
}
