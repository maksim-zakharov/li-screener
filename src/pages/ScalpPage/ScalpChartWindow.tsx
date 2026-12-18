import { useRef, type PointerEvent as ReactPointerEvent } from 'react'
import type { ResolutionString } from '@/assets/charting_library'
import { AlorChart } from '@/components/AlorChart'
import { cn } from '@/lib/utils'
import {
  clampScalpChartFloatLayout,
  scalpChartLayoutNamespace,
  SCALP_CHART_MIN_H,
  SCALP_CHART_MIN_W,
  type ScalpWorkspaceSize,
} from '@/pages/ScalpPage/scalp-chart-layout'
import { ScalpWidgetHeader } from '@/pages/ScalpPage/ScalpWidgetHeader'
import type { ScalpChartDockSide, ScalpChartFloatLayout } from '@/pages/ScalpPage/scalp-workspace-storage'

interface ScalpChartWindowProps {
  /** Тикер */
  symbol: string
  /** Геометрия окна */
  layout: ScalpChartFloatLayout
  /** Окно сейчас тащат */
  dragging: boolean
  /** Пристыкованный график тянется сплиттером, не уголком */
  docked: boolean
  /** Сторона пристыковки */
  dockSide: ScalpChartDockSide | null
  /** Размер холста для ограничения ресайза */
  workspaceSize: ScalpWorkspaceSize
  /** Закрыть */
  onRemove: () => void
  /** Поднять окно */
  onFocus: () => void
  /** Начало драга за шапку */
  onHeaderPointerDown: (event: ReactPointerEvent<HTMLElement>, origin: DOMRect) => void
  /** Новая геометрия после ресайза */
  onLayoutChange: (layout: ScalpChartFloatLayout) => void
  /** Ресайз пристыкованного графика */
  onDockResize: (size: number) => void
}

/**
 * Плавающее / пристыкованное окно графика. Драг только за шапку.
 */
export function ScalpChartWindow({
  symbol,
  layout,
  dragging,
  docked,
  dockSide,
  workspaceSize,
  onRemove,
  onFocus,
  onHeaderPointerDown,
  onLayoutChange,
  onDockResize,
}: ScalpChartWindowProps) {
  const rootRef = useRef<HTMLElement | null>(null)

  const onDockResizePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dockSide) return
    event.preventDefault()
    event.stopPropagation()
    const axis = dockSide === 'left' || dockSide === 'right' ? 'x' : 'y'
    const start = axis === 'x' ? event.clientX : event.clientY
    const startSize = axis === 'x' ? layout.w : layout.h
    const invert = dockSide === 'right' || dockSide === 'bottom'
    const onMove = (moveEvent: PointerEvent) => {
      const current = axis === 'x' ? moveEvent.clientX : moveEvent.clientY
      const delta = current - start
      onDockResize(startSize + (invert ? -delta : delta))
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const onResizePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    onFocus()
    const startX = event.clientX
    const startY = event.clientY
    const start = layout

    const onMove = (moveEvent: PointerEvent) => {
      const next = clampScalpChartFloatLayout(
        {
          ...start,
          w: Math.max(SCALP_CHART_MIN_W, start.w + (moveEvent.clientX - startX)),
          h: Math.max(SCALP_CHART_MIN_H, start.h + (moveEvent.clientY - startY)),
        },
        workspaceSize,
      )
      onLayoutChange(next)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return (
    <section
      ref={rootRef}
      className={cn(
        'absolute flex flex-col overflow-hidden border border-border bg-card shadow-lg',
        dragging ? 'pointer-events-none opacity-90' : 'pointer-events-auto',
      )}
      style={{
        left: layout.x,
        top: layout.y,
        width: layout.w,
        height: layout.h,
        zIndex: dragging ? 110 : docked ? 10 + layout.z : 20 + layout.z,
      }}
      onPointerDown={onFocus}
    >
      <ScalpWidgetHeader
        symbol={symbol}
        closeLabel={`Закрыть график ${symbol}`}
        onRemove={onRemove}
        className="cursor-move bg-muted/70"
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest('button')) return
          const origin = rootRef.current?.getBoundingClientRect()
          if (!origin) return
          onHeaderPointerDown(event, origin)
        }}
      />
      <div className="relative min-h-0 flex-1">
        <AlorChart
          symbol={symbol}
          interval={'5' as ResolutionString}
          height="100%"
          showWidgetBar={false}
          layoutNamespace={scalpChartLayoutNamespace(symbol)}
          loadLastChart={false}
          compactUi
        />
      </div>
      {!dragging && docked && dockSide ? (
        <div
          className={cn(
            'absolute z-10 bg-transparent',
            dockSide === 'left' && 'top-0 right-0 h-full w-1.5 cursor-ew-resize',
            dockSide === 'right' && 'top-0 left-0 h-full w-1.5 cursor-ew-resize',
            dockSide === 'top' && 'bottom-0 left-0 h-1.5 w-full cursor-ns-resize',
            dockSide === 'bottom' && 'top-0 left-0 h-1.5 w-full cursor-ns-resize',
          )}
          onPointerDown={onDockResizePointerDown}
        />
      ) : null}
      {dragging || docked ? null : (
        <div
          className="absolute right-0 bottom-0 z-10 size-3 cursor-se-resize"
          onPointerDown={onResizePointerDown}
        />
      )}
    </section>
  )
}
