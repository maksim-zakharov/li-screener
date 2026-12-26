import { Star } from 'lucide-react'
import { AlorChart } from '@/components/AlorChart'
import { cn } from '@/lib/utils'
import type { EnrichedArbDisplay, PerpDexArbPair } from './perpdex-types'

interface PerpDexChartSectionProps {
  /** Выбранная пара */
  chartArb: PerpDexArbPair
  /** Пара с спредом и фандингом */
  selectedEnriched: EnrichedArbDisplay
  /** Символ спреда для графика */
  chartSymbol: string
  /** Пара в избранном */
  favorite: boolean
  /** Переключить избранное */
  onToggleFavorite: () => void
  /** Компактный UI графика и шапки */
  compact?: boolean
}

/**
 * Шапка выбранной пары и график спреда PerpDex.
 */
export function PerpDexChartSection({
  chartArb,
  selectedEnriched,
  chartSymbol,
  favorite,
  onToggleFavorite,
  compact = false,
}: PerpDexChartSectionProps) {
  const spreadPositive = selectedEnriched.spread > 0
  const spreadText = `${spreadPositive ? '+' : ''}${selectedEnriched.spread.toFixed(2)}%`
  const fundingText = Number.isFinite(selectedEnriched.funding) ? `${selectedEnriched.funding.toFixed(4)}%` : '—'
  const pricesText = `${chartArb.left.exchange} ${chartArb.left.last} / ${chartArb.right.exchange} ${chartArb.right.last}`

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div
        className={cn(
          'flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border text-xs',
          compact ? 'px-3 py-2' : 'px-3 py-1.5',
        )}
      >
        <span className="text-sm font-medium">{chartArb.ticker}</span>
        <span className={spreadPositive ? 'text-emerald-400' : 'text-destructive'}>{spreadText}</span>
        <span className="min-w-0 truncate text-muted-foreground">{pricesText}</span>
        <span>фандинг {fundingText}</span>
        <button
          type="button"
          className={cn(
            'inline-flex items-center gap-1 text-muted-foreground hover:text-foreground',
            compact && 'min-h-9 px-1',
          )}
          onClick={onToggleFavorite}
        >
          <Star className={cn('size-3.5', favorite && 'fill-yellow-500 text-yellow-500')} />
          {favorite ? 'избранное' : 'в избранное'}
        </button>
      </div>
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
        <AlorChart
          symbol={chartSymbol}
          height="100%"
          showWidgetBar={false}
          layoutNamespace="perpdex"
          loadLastChart={false}
          compactUi={compact}
        />
      </div>
    </div>
  )
}
