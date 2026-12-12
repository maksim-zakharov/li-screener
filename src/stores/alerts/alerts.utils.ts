import type { Alert } from './alerts.types'

const EMPTY_INDEX: Record<string, Alert[]> = Object.freeze({})

/** Пустой список алертов (стабильная ссылка для селекторов). */
export const EMPTY_ALERTS: Alert[] = []

/** Нормализует тикер для индексации. */
export function normalizeAlertTickerKey(ticker: string): string {
  return ticker.trim().toUpperCase()
}

/**
 * Приводит тикер алерта к каноническому виду с графика.
 * TradingView PlusClick часто отдаёт UPPERCASE / с префиксом биржи.
 */
export function canonicalizeAlertChartTicker(
  raw: string,
  candidates: readonly string[] | undefined,
  fallback = '',
): string {
  const trimmed = raw
    .trim()
    .replace(/^MOEX:/i, '')
    .replace(/^SPBX:/i, '')
  if (!trimmed) return fallback.trim()
  const key = normalizeAlertTickerKey(trimmed)
  const matched = candidates?.find((candidate) => normalizeAlertTickerKey(candidate) === key)
  if (matched) return matched.trim()
  if (fallback.trim() && normalizeAlertTickerKey(fallback) === key) return fallback.trim()
  return trimmed
}

/** Нормализует алерт после загрузки / создания. */
export function normalizeAlert(alert: Alert): Alert {
  const createdAtMs =
    typeof alert.createdAtMs === 'number' && Number.isFinite(alert.createdAtMs) && alert.createdAtMs > 0
      ? alert.createdAtMs
      : Date.now()
  return {
    ...alert,
    ticker: alert.ticker.trim(),
    enabled: alert.enabled !== false,
    createdAtMs,
  }
}

/** Уникальный ключ алерта для сравнения и удаления. */
export function getAlertIdentity(alert: Alert): string {
  return [
    'manual',
    normalizeAlertTickerKey(alert.ticker),
    alert.price,
    alert.condition,
    alert.trigger,
    alert.message ?? '',
  ].join('|')
}

/** Сравнивает два алерта по бизнес-ключу (не по ссылке). */
export function areAlertsEqual(a: Alert, b: Alert): boolean {
  return getAlertIdentity(a) === getAlertIdentity(b)
}

/** Индекс алертов по тикеру для O(1) выборки. */
export function buildAlertsByTickerIndex(alerts: Alert[]): Record<string, Alert[]> {
  const index: Record<string, Alert[]> = {}
  for (const alert of alerts) {
    const key = normalizeAlertTickerKey(alert.ticker)
    const bucket = index[key] ?? []
    bucket.push(alert)
    index[key] = bucket
  }
  return index
}

/** Алерты по тикеру из индекса. */
export function getAlertsFromIndex(
  index: Record<string, Alert[]>,
  ticker: string,
  onlyEnabled = true,
): Alert[] {
  const rows = index[normalizeAlertTickerKey(ticker)] ?? EMPTY_ALERTS
  if (!onlyEnabled) {
    return rows
  }
  return rows.filter((alert) => alert.enabled !== false)
}

/** Подпись линии алерта на графике TradingView. */
export function getAlertPositionLineText(alert: Alert): string {
  return `🔔 ${alert.ticker}, ${alert.condition === 'lessThen' ? 'Меньше' : 'Больше'} чем ${alert.price.toFixed(5)}`
}

/** Пустой индекс (стабильная ссылка). */
export function emptyAlertsByTickerIndex(): Record<string, Alert[]> {
  return EMPTY_INDEX
}
