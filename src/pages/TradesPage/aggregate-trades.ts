/** Окно агрегации сделок, мс. */
export const TRADES_AGGREGATE_MS = 200

/**
 * Макс. число строк в списке (новые сверху).
 * `0` / не задано в merge — без обрезки (нужно для ленты за весь день).
 */
export const TRADES_LIST_MAX_ROWS = 0

/** Сторона агрессора. */
export type TradeSide = 'buy' | 'sell'

/** Сырая сделка для агрегации. */
export interface RawTradePrint {
  /** Время, мс */
  timeMs: number
  /** Цена */
  price: number
  /** Объём (лоты) */
  qty: number
  /** Сторона агрессора */
  side: TradeSide
  /** Id сделки Alor (для дедупа) */
  id?: string
}

/** Агрегированная строка ленты (окно 200 мс × сторона). */
export interface AggregatedTradeRow {
  /** Ключ бакета */
  key: string
  /** Начало окна, мс */
  bucketMs: number
  /** Время первой сделки в окне, мс */
  firstTimeMs: number
  /** Время последней сделки в окне, мс */
  lastTimeMs: number
  /** Сторона агрессора */
  side: TradeSide
  /** Суммарный объём */
  qty: number
  /** Мин. цена */
  minPrice: number
  /** Макс. цена */
  maxPrice: number
  /** Число исходных принтов */
  count: number
}

/**
 * Ключ бакета: floor(time / ms) × сторона.
 */
export function tradeAggregateKey(timeMs: number, side: TradeSide, aggregateMs = TRADES_AGGREGATE_MS): string {
  const windowMs = resolveAggregateMs(aggregateMs)
  const bucket = Math.floor(timeMs / windowMs) * windowMs
  return `${bucket}|${side}`
}

/**
 * Вмерживает сделки в агрегированные строки (новые сверху при сортировке).
 */
export function mergeAggregatedTrades(
  prev: readonly AggregatedTradeRow[],
  incoming: readonly RawTradePrint[],
  options?: {
    /** Окно агрегации, мс */
    aggregateMs?: number
    /** Лимит строк */
    maxRows?: number
  },
): AggregatedTradeRow[] {
  const aggregateMs = resolveAggregateMs(options?.aggregateMs)
  const requestedMax =
    typeof options?.maxRows === 'number' && Number.isFinite(options.maxRows)
      ? Math.floor(options.maxRows)
      : TRADES_LIST_MAX_ROWS
  const maxRows = requestedMax > 0 ? requestedMax : 0

  const map = new Map<string, AggregatedTradeRow>()
  for (const row of prev) {
    map.set(row.key, { ...row })
  }

  for (const trade of incoming) {
    if (!(trade.timeMs > 0) || !(trade.price > 0) || !(trade.qty > 0)) continue
    if (trade.side !== 'buy' && trade.side !== 'sell') continue

    const key = tradeAggregateKey(trade.timeMs, trade.side, aggregateMs)
    const bucketMs = Math.floor(trade.timeMs / aggregateMs) * aggregateMs
    const existing = map.get(key)
    if (!existing) {
      map.set(key, {
        key,
        bucketMs,
        firstTimeMs: trade.timeMs,
        lastTimeMs: trade.timeMs,
        side: trade.side,
        qty: trade.qty,
        minPrice: trade.price,
        maxPrice: trade.price,
        count: 1,
      })
      continue
    }

    existing.qty += trade.qty
    existing.count += 1
    existing.firstTimeMs = Math.min(existing.firstTimeMs, trade.timeMs)
    existing.lastTimeMs = Math.max(existing.lastTimeMs, trade.timeMs)
    existing.minPrice = Math.min(existing.minPrice, trade.price)
    existing.maxPrice = Math.max(existing.maxPrice, trade.price)
  }

  const sorted = [...map.values()].sort(compareAggregatedTradeRowsDesc)
  if (!(maxRows > 0) || sorted.length <= maxRows) return sorted
  return sorted.slice(0, maxRows)
}

/**
 * Новые сверху: lastTimeMs desc, затем side.
 */
export function compareAggregatedTradeRowsDesc(a: AggregatedTradeRow, b: AggregatedTradeRow): number {
  if (a.lastTimeMs !== b.lastTimeMs) return b.lastTimeMs - a.lastTimeMs
  if (a.bucketMs !== b.bucketMs) return b.bucketMs - a.bucketMs
  return a.side.localeCompare(b.side)
}

function resolveAggregateMs(aggregateMs: number | undefined): number {
  if (typeof aggregateMs === 'number' && Number.isFinite(aggregateMs) && aggregateMs > 0) {
    return aggregateMs
  }
  return TRADES_AGGREGATE_MS
}
