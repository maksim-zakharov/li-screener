import { useMemo } from 'react'
import { XIcon } from 'lucide-react'
import { List, type RowComponentProps } from 'react-window'
import { Card, CardContent, CardHeader, CardTitle } from '@max89701/react-bybit-uikit/card'
import { cn } from '@/lib/utils'
import {
  TRADES_AGGREGATE_MS,
  type AggregatedTradeRow,
} from '@/pages/TradesPage/aggregate-trades'
import { InstrumentTradesFiltersPopover } from '@/pages/TradesPage/InstrumentTradesFiltersPopover'
import {
  applyTradeCardFilters,
  hasActiveTradeFilters,
  type TradeCardFilters,
} from '@/pages/TradesPage/trade-filters'
import { useInstrumentTrades } from '@/pages/TradesPage/useInstrumentTrades'

interface InstrumentTradesCardProps {
  /** Тикер */
  symbol: string
  /** Подпись */
  title?: string
  /** Фильтры ленты */
  filters: TradeCardFilters
  /** Смена фильтров */
  onFiltersChange: (filters: TradeCardFilters) => void
  /** Удалить карточку из workspace */
  onRemove: (symbol: string) => void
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
 * Карточка ленты сделок в рабочем пространстве.
 */
export function InstrumentTradesCard({
  symbol,
  title,
  filters,
  onFiltersChange,
  onRemove,
}: InstrumentTradesCardProps) {
  const { rows, loading, error, live } = useInstrumentTrades(symbol)
  const visibleRows = useMemo(() => applyTradeCardFilters(rows, filters), [rows, filters])
  const filtered = hasActiveTradeFilters(filters)
  const subtitleParts = [
    title && title !== symbol ? title : null,
    `${TRADES_AGGREGATE_MS} мс`,
    live ? 'live' : null,
    loading ? 'загрузка…' : null,
    filtered ? `фильтр ${visibleRows.length}/${rows.length}` : null,
  ].filter(Boolean)

  const rowProps = useMemo<TradeVirtualRowProps>(
    () => ({ rows: visibleRows }),
    [visibleRows],
  )

  return (
    <Card className="flex h-full min-h-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-card py-0 shadow-none">
      <CardHeader className="flex shrink-0 flex-row items-start justify-between gap-2 px-2 py-1.5">
        <div className="min-w-0">
          <CardTitle className="truncate text-sm font-semibold tabular-nums">{symbol}</CardTitle>
          <p className="truncate text-xs text-muted-foreground">{subtitleParts.join(' · ')}</p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <InstrumentTradesFiltersPopover filters={filters} onChange={onFiltersChange} />
          <button
            type="button"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
            aria-label={`Убрать ${symbol}`}
            onClick={() => onRemove(symbol)}
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col px-0 pb-0 pt-0">
        {error ? <p className="px-2 text-xs text-destructive">{error}</p> : null}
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
      </CardContent>
    </Card>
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
