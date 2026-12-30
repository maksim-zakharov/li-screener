import { FilterIcon } from 'lucide-react'
import { Button } from '@max89701/react-bybit-uikit/button'
import { Input } from '@max89701/react-bybit-uikit/input'
import { Label } from '@max89701/react-bybit-uikit/label'
import { Popover, PopoverContent, PopoverTrigger } from '@max89701/react-bybit-uikit/popover'
import { cn } from '@/lib/utils'
import {
  hasActiveTradeFilters,
  type TradeCardFilters,
  type TradeSideFilter,
} from '@/pages/TradesPage/trade-filters'

interface InstrumentTradesFiltersPopoverProps {
  /** Текущие фильтры */
  filters: TradeCardFilters
  /** Изменение фильтров */
  onChange: (next: TradeCardFilters) => void
  /** Компактная кнопка для шапки скальпа */
  compact?: boolean
}

const SIDE_OPTIONS: Array<{ value: TradeSideFilter; label: string }> = [
  { value: 'all', label: 'Все' },
  { value: 'buy', label: 'Buy' },
  { value: 'sell', label: 'Sell' },
]

/**
 * Кнопка + popover фильтра сделок карточки.
 */
export function InstrumentTradesFiltersPopover({
  filters,
  onChange,
  compact = false,
}: InstrumentTradesFiltersPopoverProps) {
  const active = hasActiveTradeFilters(filters)

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className={cn(
            compact ? 'size-4 shrink-0 p-0 text-muted-foreground' : 'h-7 w-7 shrink-0 text-muted-foreground',
            active && 'text-primary hover:text-primary',
          )}
          aria-label="Фильтры сделок"
          title="Фильтры сделок"
        >
          <FilterIcon className={compact ? 'size-3' : 'h-4 w-4'} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 space-y-3 p-3">
        <div className="text-sm font-medium">Фильтр сделок</div>

        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">Сторона</Label>
          <div className="grid grid-cols-3 gap-1">
            {SIDE_OPTIONS.map((option) => {
              const selected = filters.side === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  className={cn(
                    'h-8 rounded border border-input text-xs hover:bg-accent',
                    selected && 'border-primary bg-accent font-medium',
                  )}
                  onClick={() => onChange({ ...filters, side: option.value })}
                >
                  {option.label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="trades-filter-min-qty" className="text-xs text-muted-foreground">
            Мин. объём
          </Label>
          <Input
            id="trades-filter-min-qty"
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            placeholder="0 — без фильтра"
            value={filters.minQty > 0 ? String(filters.minQty) : ''}
            onChange={(event) => {
              const raw = event.target.value.trim().replace(',', '.')
              if (!raw) {
                onChange({ ...filters, minQty: 0 })
                return
              }
              const n = Number.parseFloat(raw)
              onChange({
                ...filters,
                minQty: Number.isFinite(n) && n > 0 ? n : 0,
              })
            }}
          />
        </div>

        {active ? (
          <button
            type="button"
            className="w-full rounded border border-input px-2 py-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
            onClick={() => onChange({ side: 'all', minQty: 0 })}
          >
            Сбросить
          </button>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
