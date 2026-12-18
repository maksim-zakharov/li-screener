import { X } from 'lucide-react'
import { AlorChart } from '@/components/AlorChart'

interface ScalpChartPanelProps {
  /** Тикер */
  symbol: string
  /** Закрыть виджет */
  onRemove: () => void
}

/**
 * График TradingView на вкладке скальпа.
 */
export function ScalpChartPanel({ symbol, onRemove }: ScalpChartPanelProps) {
  return (
    <section className="flex h-full min-h-0 min-w-[420px] flex-1 flex-col overflow-hidden border-r border-border bg-card last:border-r-0">
      <header className="flex h-8 shrink-0 items-center gap-1 border-b border-border px-2">
        <span className="min-w-0 flex-1 truncate text-xs font-semibold tabular-nums">{symbol}</span>
        <button
          type="button"
          className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label={`Закрыть график ${symbol}`}
          onClick={onRemove}
        >
          <X className="size-3.5" />
        </button>
      </header>
      <div className="relative min-h-0 flex-1">
        <AlorChart symbol={symbol} height="100%" showWidgetBar={false} />
      </div>
    </section>
  )
}
