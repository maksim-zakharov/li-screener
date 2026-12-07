/** Метрики синтетических OI-символов для TradingView Compare/Overlay. */
export type OiChartMetric = 'fizLong' | 'fizShort' | 'yurLong' | 'yurShort'

/** Описание серии Δ ОИ на графике. */
export interface OiCompareSeriesConfig {
  /** Ключ метрики. */
  metric: OiChartMetric
  /** Подпись в легенде (как на старом LWC). */
  title: string
}

/** Префикс синтетических тикеров datafeed. */
export const OI_SYMBOL_PREFIX = 'OI:'

/**
 * Цвета столбцов как у Volume на TradingView:
 * up `#26a69a`, down `#ef5350`.
 */
export const OI_VOLUME_UP_COLOR = '#26a69a'
export const OI_VOLUME_DOWN_COLOR = '#ef5350'

/** Четыре панели Δ ОИ (лейблы как на старом lightweight-charts). */
export const OI_COMPARE_SERIES: readonly OiCompareSeriesConfig[] = [
  { metric: 'fizLong', title: 'ОИ Δ Физ Long' },
  { metric: 'fizShort', title: 'ОИ Δ Физ Short' },
  { metric: 'yurLong', title: 'ОИ Δ Юр Long' },
  { metric: 'yurShort', title: 'ОИ Δ Юр Short' },
]

/**
 * Разобранный синтетический тикер `OI:SI-12.26:fizLong`.
 */
export interface ParsedOiChartSymbol {
  /** Базовый Alor/MOEX тикер. */
  ticker: string
  /** Метрика OI. */
  metric: OiChartMetric
}

const OI_METRICS = new Set<string>(['fizLong', 'fizShort', 'yurLong', 'yurShort'])

/** Собирает синтетический тикер для datafeed / Compare. */
export function formatOiChartSymbol(ticker: string, metric: OiChartMetric): string {
  return `${OI_SYMBOL_PREFIX}${ticker.trim()}:${metric}`
}

/** Разбирает `OI:TICKER:metric`; иначе null. */
export function parseOiChartSymbol(symbolName: string): ParsedOiChartSymbol | null {
  const raw = symbolName.trim().replace(/^\[/, '').replace(/\]$/, '')
  if (!raw.toUpperCase().startsWith('OI:')) {
    return null
  }
  const body = raw.slice(OI_SYMBOL_PREFIX.length)
  const sep = body.lastIndexOf(':')
  if (sep <= 0) {
    return null
  }
  const ticker = body.slice(0, sep).trim()
  const metric = body.slice(sep + 1).trim()
  if (!ticker || !OI_METRICS.has(metric)) {
    return null
  }
  return { ticker, metric: metric as OiChartMetric }
}

/** Список символов для окна Compare у выбранного тикера. */
export function oiCompareSymbolsForTicker(ticker: string): Array<{ symbol: string; title: string }> {
  return OI_COMPARE_SERIES.map((item) => ({
    symbol: formatOiChartSymbol(ticker, item.metric),
    title: item.title,
  }))
}
