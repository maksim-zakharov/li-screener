import { useMemo } from 'react'
import { List, type RowComponentProps } from 'react-window'
import { cn } from '@/lib/utils'
import type { AggregatedTradeRow } from '@/pages/TradesPage/aggregate-trades'
import {
  applyTradeCardFilters,
  type TradeCardFilters,
} from '@/pages/TradesPage/trade-filters'
import { useInstrumentTrades } from '@/pages/TradesPage/useInstrumentTrades'

interface InstrumentTradesTapeProps {
  /** Тикер */
  symbol: string
  /** Фильтры ленты */
  filters: TradeCardFilters
}

/** Высота строки + зазор 2px (как space-y-0.5 в реплее). */
const TRADE_ROW_HEIGHT_PX = 34

/** Оболочка строки как TWAP в реплее. */
const ROW_BASE_CLASS =
  'flex h-8 w-full min-w-0 items-center gap-x-2 overflow-hidden px-2 text-left text-xs tabular-nums'

interface TradeVirtualRowProps {
  /** Отфильтрованные строки */
  rows: readonly AggregatedTradeRow[]
}

/**
 * Лента сделок дня: REST + live, агрегация 200 мс, фильтр стороны и объёма.
 */
export function InstrumentTradesTape({ symbol, filters }: InstrumentTradesTapeProps) {
  const { rows, loading, error } = useInstrumentTrades(symbol)
  const visibleRows = useMemo(() => applyTradeCardFilters(rows, filters), [rows, filters])

  const rowProps = useMemo<TradeVirtualRowProps>(() => ({ rows: visibleRows }), [visibleRows])

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {error ? <p className="px-2 pt-1 text-xs text-destructive">{error}</p> : null}
      <div className="relative min-h-0 flex-1">
        {!loading && !error && visibleRows.length === 0 ? (
          <p className="flex h-full min-h-[80px] items-center justify-center px-2 text-center text-xs text-muted-foreground">
            {rows.length > 0 ? 'Нет сделок по фильтру' : 'Нет сделок'}
          </p>
        ) : visibleRows.length > 0 ? (
          <List
            className="absolute inset-0"
            rowComponent={TradeVirtualRow}
            rowCount={visibleRows.length}
            rowHeight={TRADE_ROW_HEIGHT_PX}
            rowProps={rowProps}
            overscanCount={12}
          />
        ) : null}
      </div>
    </div>
  )
}

function TradeVirtualRow({
  index,
  style,
  ariaAttributes,
  rows,
}: RowComponentProps<TradeVirtualRowProps>) {
  const row = rows[index]
  if (!row) return null
  return (
    <div {...ariaAttributes} style={style} className="px-0 pb-0.5">
      <TradeRow row={row} />
    </div>
  )
}

function TradeRow({ row }: { row: AggregatedTradeRow }) {
  const isBuy = row.side === 'buy'
  const priceLabel =
    row.minPrice === row.maxPrice
      ? formatPrice(row.minPrice)
      : `${formatPrice(row.minPrice)}–${formatPrice(row.maxPrice)}`
  const timeLabel =
    row.firstTimeMs !== row.lastTimeMs
      ? `${formatClockLocal(row.firstTimeMs)}→${formatClockLocal(row.lastTimeMs)}`
      : formatClockLocal(row.lastTimeMs)

  return (
    <div
      className={cn(
        ROW_BASE_CLASS,
        isBuy ? 'bg-[color:var(--success-bg)]' : 'bg-[color:var(--destructive-bg)]',
      )}
    >
      <span
        className={cn(
          'shrink-0 rounded px-1 py-0.5 text-[10px] font-semibold leading-none text-white',
          isBuy ? 'bg-[color:var(--success-soft)]' : 'bg-[color:var(--destructive-soft)]',
        )}
      >
        {isBuy ? 'Buy' : 'Sell'}
      </span>
      <span className="min-w-0 flex-1 truncate text-white">
        {timeLabel} · {priceLabel}
      </span>
      <span
        className={cn(
          'shrink-0 font-semibold',
          isBuy ? 'text-success' : 'text-destructive',
        )}
      >
        {formatCompactVolume(row.qty)}
        {row.count > 1 ? ` ×${row.count}` : ''}
      </span>
    </div>
  )
}

/** Часы локальные HH:mm:ss — как formatClock в реплее. */
function formatClockLocal(timeMs: number): string {
  if (!(timeMs > 0)) return '—'
  const d = new Date(timeMs)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function formatPrice(price: number): string {
  if (!(Number.isFinite(price) && price > 0)) return '—'
  if (price >= 1000) {
    return price.toLocaleString('ru-RU', { maximumFractionDigits: 2 })
  }
  if (price >= 10) {
    return price.toLocaleString('ru-RU', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 4,
    })
  }
  return price.toLocaleString('ru-RU', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 6,
  })
}

/** Компактный объём как в ReplayAlgosPanel. */
function formatCompactVolume(value: number): string {
  if (!Number.isFinite(value)) return '—'
  if (Math.abs(value) >= 1000) {
    return `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)}k`
  }
  return String(Math.round(value * 100) / 100)
}
