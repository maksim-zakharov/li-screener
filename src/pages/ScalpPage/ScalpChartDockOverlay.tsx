import { cn } from '@/lib/utils'
import type { ScalpChartDockSide } from '@/pages/ScalpPage/scalp-workspace-storage'

const SIDE_LABEL: Record<ScalpChartDockSide, string> = {
  left: 'слева',
  right: 'справа',
  top: 'сверху',
  bottom: 'снизу',
}

interface ScalpChartDockOverlayProps {
  /** Id стакана */
  orderbookId: string
  /** Сторона под курсором */
  activeSide: ScalpChartDockSide | null
}

/**
 * Контейнер поверх стакана: иконки, куда поставить график.
 */
export function ScalpChartDockOverlay({ orderbookId, activeSide }: ScalpChartDockOverlayProps) {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-background/25">
      <div className="grid grid-cols-3 grid-rows-3 gap-1.5">
        <span />
        <DockSideButton orderbookId={orderbookId} side="top" active={activeSide === 'top'} />
        <span />
        <DockSideButton orderbookId={orderbookId} side="left" active={activeSide === 'left'} />
        <span />
        <DockSideButton orderbookId={orderbookId} side="right" active={activeSide === 'right'} />
        <span />
        <DockSideButton orderbookId={orderbookId} side="bottom" active={activeSide === 'bottom'} />
        <span />
      </div>
    </div>
  )
}

function DockSideButton({
  orderbookId,
  side,
  active,
}: {
  orderbookId: string
  side: ScalpChartDockSide
  active: boolean
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      data-scalp-dock-orderbook={orderbookId}
      data-scalp-dock-side={side}
      aria-label={`Показать график ${SIDE_LABEL[side]}`}
      className={cn(
        'pointer-events-auto inline-flex size-10 items-center justify-center border-2 bg-muted/90 shadow-sm',
        active ? 'border-sky-400 bg-sky-500/30' : 'border-sky-500/80',
      )}
    >
      <DockSideGlyph side={side} active={active} />
    </button>
  )
}

function DockSideGlyph({ side, active }: { side: ScalpChartDockSide; active: boolean }) {
  const fill = active ? 'bg-sky-300' : 'bg-sky-400'
  return (
    <span className="relative block size-6 border border-sky-200/80 bg-background/70">
      <span
        className={cn(
          'absolute',
          fill,
          side === 'left' && 'inset-y-0.5 left-0.5 w-2',
          side === 'right' && 'inset-y-0.5 right-0.5 w-2',
          side === 'top' && 'inset-x-0.5 top-0.5 h-2',
          side === 'bottom' && 'inset-x-0.5 bottom-0.5 h-2',
        )}
      />
    </span>
  )
}
