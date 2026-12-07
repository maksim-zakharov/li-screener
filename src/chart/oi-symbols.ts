/** Метрики синтетических OI-символов для TradingView Compare/Overlay. */
export type OiChartMetric = 'fizLong' | 'fizShort' | 'yurLong' | 'yurShort'

/** Описание серии Δ ОИ на графике. */
export interface OiCompareSeriesConfig {
  /** Ключ метрики. */
  metric: OiChartMetric
  /** Подпись в легенде (как на старом LWC) — она же TV `name`/`ticker`. */
  title: string
}

/**
 * Цвета столбцов как у Volume на тёмном фоне
 * (`#26a69a` / `#ef5350` при transparency 50 → только #RRGGBB).
 */
export const OI_VOLUME_UP_COLOR = '#1B5B55'
export const OI_VOLUME_DOWN_COLOR = '#7F3130'

/** Четыре панели Δ ОИ (лейблы как на старом lightweight-charts). */
export const OI_COMPARE_SERIES: readonly OiCompareSeriesConfig[] = [
  { metric: 'fizLong', title: 'ОИ Δ Физ Long' },
  { metric: 'fizShort', title: 'ОИ Δ Физ Short' },
  { metric: 'yurLong', title: 'ОИ Δ Юр Long' },
  { metric: 'yurShort', title: 'ОИ Δ Юр Short' },
]

const TITLE_TO_METRIC = new Map(
  OI_COMPARE_SERIES.map((item) => [item.title, item.metric] as const),
)

/**
 * Разобранный OI-символ: метрика + базовый Alor-тикер (из datafeed context).
 */
export interface ParsedOiChartSymbol {
  /** Базовый Alor/MOEX тикер. */
  ticker: string
  /** Метрика OI. */
  metric: OiChartMetric
}

/**
 * Символ для createStudy / resolve.
 * Без `:` — иначе TV ломает ticker (док: colon только в формате EXCHANGE:SYMBOL).
 * name === ticker === title → без двойного resolveSymbol.
 */
export function formatOiChartSymbol(metric: OiChartMetric): string {
  const series = OI_COMPARE_SERIES.find((item) => item.metric === metric)
  return series?.title ?? metric
}

/** Разбирает title / metric-ключ в метрику; иначе null. */
export function parseOiMetric(symbolName: string): OiChartMetric | null {
  const raw = symbolName.trim().replace(/^\[/, '').replace(/\]$/, '')
  if (!raw) {
    return null
  }
  const byTitle = TITLE_TO_METRIC.get(raw)
  if (byTitle) {
    return byTitle
  }
  // Legacy wire `OI:TICKER:metric` / `OI_metric`
  if (raw.toUpperCase().startsWith('OI:')) {
    const metric = raw.slice(raw.lastIndexOf(':') + 1).trim()
    if (TITLE_TO_METRIC.has(metric) || isOiMetric(metric)) {
      return metric as OiChartMetric
    }
  }
  if (raw.toUpperCase().startsWith('OI_')) {
    const metric = raw.slice(3).trim()
    if (isOiMetric(metric)) {
      return metric
    }
  }
  if (isOiMetric(raw)) {
    return raw
  }
  return null
}

function isOiMetric(value: string): value is OiChartMetric {
  return (
    value === 'fizLong' ||
    value === 'fizShort' ||
    value === 'yurLong' ||
    value === 'yurShort'
  )
}

/** Список символов для окна Compare (titles). */
export function oiCompareSymbolsForTicker(
  _ticker: string,
): Array<{ symbol: string; title: string }> {
  return OI_COMPARE_SERIES.map((item) => ({
    symbol: item.title,
    title: item.title,
  }))
}
