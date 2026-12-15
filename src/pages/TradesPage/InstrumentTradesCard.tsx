import { useMemo } from 'react'
import { XIcon } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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

  return (
    <Card className="flex h-full min-h-0 flex-col gap-0 overflow-hidden rounded-none border-0 py-0 shadow-none">
      <CardHeader className="flex shrink-0 flex-row items-start justify-between gap-2 px-3 py-2">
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
      <CardContent className="flex min-h-0 flex-1 flex-col gap-1 px-3 pb-2 pt-2">
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
        <div className="grid shrink-0 grid-cols-[5rem_3.5rem_1fr_3.5rem] gap-x-2 border-b border-border pb-1 text-[10px] text-muted-foreground">
          <span>Время</span>
          <span>Стор.</span>
          <span className="text-right">Цена</span>
          <span className="text-right">Объём</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain font-mono text-xs">
          {!loading && !error && visibleRows.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">
              {rows.length > 0 ? 'Нет сделок по фильтру' : 'Нет сделок'}
            </p>
          ) : null}
          {visibleRows.map((row) => (
            <TradeRow key={row.key} row={row} />
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

function TradeRow({ row }: { row: AggregatedTradeRow }) {
  const isBuy = row.side === 'buy'
  const priceLabel =
    row.minPrice === row.maxPrice
      ? formatPrice(row.minPrice)
      : `${formatPrice(row.minPrice)}–${formatPrice(row.maxPrice)}`

  return (
    <div
      className={cn(
        'grid grid-cols-[5rem_3.5rem_1fr_3.5rem] gap-x-2 border-b border-border/40 py-1 tabular-nums',
        isBuy ? 'text-emerald-500' : 'text-rose-500',
      )}
    >
      <span className="text-muted-foreground">{formatTimeMsk(row.lastTimeMs)}</span>
      <span>{isBuy ? 'Buy' : 'Sell'}</span>
      <span className="text-right text-foreground">{priceLabel}</span>
      <span className="text-right">
        {formatQty(row.qty)}
        {row.count > 1 ? (
          <span className="ml-0.5 text-[9px] text-muted-foreground">×{row.count}</span>
        ) : null}
      </span>
    </div>
  )
}

function formatTimeMsk(timeMs: number): string {
  if (!(timeMs > 0)) return '—'
  const d = new Date(timeMs + 3 * 60 * 60 * 1000)
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  const ss = String(d.getUTCSeconds()).padStart(2, '0')
  const ms = String(d.getUTCMilliseconds()).padStart(3, '0')
  return `${hh}:${mm}:${ss}.${ms}`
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

function formatQty(qty: number): string {
  if (!(Number.isFinite(qty) && qty > 0)) return '—'
  const abs = Math.abs(qty)
  if (Number.isInteger(abs)) {
    return abs.toLocaleString('ru-RU')
  }
  return abs.toLocaleString('ru-RU', { maximumFractionDigits: 4 })
}
