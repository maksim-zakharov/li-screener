import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { cn } from '@/lib/utils'
import { ScalpChartWindow } from '@/pages/ScalpPage/ScalpChartWindow'
import { ScalpTapeWindow } from '@/pages/ScalpPage/ScalpTapeWindow'
import { ScalpTwapWindow } from '@/pages/ScalpPage/ScalpTwapWindow'
import { ScalpChartDockOverlay } from '@/pages/ScalpPage/ScalpChartDockOverlay'
import {
  clampScalpChartFloatLayout,
  defaultScalpChartDockSize,
  defaultScalpTwapDockSize,
  listDockedScalpCharts,
  SCALP_CHART_MIN_H,
  SCALP_CHART_MIN_W,
  SCALP_DOCKED_CHART_Z,
  SCALP_TWAP_MIN_H,
  SCALP_TWAP_MIN_W,
  nextScalpChartZ,
  readScalpDockTarget,
  resolveScalpChartLayout,
  type ScalpWorkspaceSize,
} from '@/pages/ScalpPage/scalp-chart-layout'
import { ScalpOrderbookPanel } from '@/pages/ScalpPage/ScalpOrderbookPanel'
import {
  isScalpNarrowOverlayKind,
  isScalpOverlayKind,
  type ScalpChartDockSide,
  type ScalpChartFloatLayout,
  type ScalpChartLayout,
  type ScalpWidget,
} from '@/pages/ScalpPage/scalp-workspace-storage'
import {
  DEFAULT_TRADE_CARD_FILTERS,
  type TradeCardFilters,
} from '@/pages/TradesPage/trade-filters'

interface ScalpWorkspaceCanvasProps {
  /** Виджеты активной вкладки */
  widgets: readonly ScalpWidget[]
  /** Удалить виджет */
  onRemoveWidget: (widgetId: string) => void
  /** Сохранить раскладку графика */
  onChartLayoutChange: (widgetId: string, layout: ScalpChartLayout) => void
  /** Сохранить фильтры ленты */
  onTapeFiltersChange: (widgetId: string, filters: TradeCardFilters) => void
}

interface DockHover {
  /** Id стакана */
  orderbookId: string
  /** Сторона */
  side: ScalpChartDockSide
}

interface DragSession {
  /** Id графика */
  chartId: string
  /** Смещение курсора от левого верхнего угла окна */
  offsetX: number
  offsetY: number
  /** Стартовая точка, чтобы отличить клик от драга */
  startX: number
  startY: number
  /** Уже начали тащить */
  moved: boolean
  /** Ширина окна в момент захвата */
  width: number
  /** Высота окна в момент захвата */
  height: number
}

interface SlotRect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Холст вкладки: стаканы в ряд, графики плавают или стыкуются к сторонам стакана.
 */
export function ScalpWorkspaceCanvas({
  widgets,
  onRemoveWidget,
  onChartLayoutChange,
  onTapeFiltersChange,
}: ScalpWorkspaceCanvasProps) {
  const workspaceRef = useRef<HTMLDivElement | null>(null)
  const slotElsRef = useRef<Map<string, HTMLElement>>(new Map())
  const dragRef = useRef<DragSession | null>(null)
  const dragFloatRef = useRef<ScalpChartFloatLayout | null>(null)
  const widgetsRef = useRef(widgets)
  const onChartLayoutChangeRef = useRef(onChartLayoutChange)

  useEffect(() => {
    widgetsRef.current = widgets
    onChartLayoutChangeRef.current = onChartLayoutChange
  }, [widgets, onChartLayoutChange])

  const [workspaceSize, setWorkspaceSize] = useState<ScalpWorkspaceSize>({ width: 0, height: 0 })
  const [slotRects, setSlotRects] = useState<Record<string, SlotRect>>({})
  const [orderbookRects, setOrderbookRects] = useState<Record<string, SlotRect>>({})
  const [draggingChartId, setDraggingChartId] = useState<string | null>(null)
  const [dragFloat, setDragFloat] = useState<ScalpChartFloatLayout | null>(null)
  const [hoverDock, setHoverDock] = useState<DockHover | null>(null)

  const orderbooks = useMemo(() => widgets.filter((widget) => widget.kind === 'orderbook'), [widgets])
  const charts = useMemo(() => widgets.filter((widget) => widget.kind === 'chart'), [widgets])
  const twaps = useMemo(() => widgets.filter((widget) => widget.kind === 'twap'), [widgets])
  const tapes = useMemo(() => widgets.filter((widget) => widget.kind === 'tape'), [widgets])

  const measure = useCallback(() => {
    const workspace = workspaceRef.current
    if (!workspace) return
    const ws = workspace.getBoundingClientRect()
    setWorkspaceSize({ width: ws.width, height: ws.height })
    const next: Record<string, SlotRect> = {}
    for (const [id, el] of slotElsRef.current) {
      const rect = el.getBoundingClientRect()
      next[id] = {
        x: rect.left - ws.left,
        y: rect.top - ws.top,
        w: rect.width,
        h: rect.height,
      }
    }
    setSlotRects(next)
    const books: Record<string, SlotRect> = {}
    for (const el of workspace.querySelectorAll<HTMLElement>('[data-scalp-orderbook-id]')) {
      const id = el.dataset.scalpOrderbookId?.trim()
      if (!id) continue
      const rect = el.getBoundingClientRect()
      books[id] = {
        x: rect.left - ws.left,
        y: rect.top - ws.top,
        w: rect.width,
        h: rect.height,
      }
    }
    setOrderbookRects(books)
  }, [])

  useLayoutEffect(() => {
    measure()
  }, [measure, widgets, draggingChartId])

  useEffect(() => {
    const workspace = workspaceRef.current
    if (!workspace) return
    const observer = new ResizeObserver(() => measure())
    observer.observe(workspace)
    for (const el of slotElsRef.current.values()) observer.observe(el)
    return () => observer.disconnect()
  }, [measure, widgets, draggingChartId])

  const setSlotEl = (chartId: string, el: HTMLElement | null) => {
    if (el) slotElsRef.current.set(chartId, el)
    else slotElsRef.current.delete(chartId)
  }

  const focusOverlay = (widgetId: string) => {
    const widget = widgetsRef.current.find((item) => item.id === widgetId)
    if (!widget || !isScalpOverlayKind(widget.kind)) return
    const layout = resolveScalpChartLayout(widget, 2)
    if (layout.mode !== 'float') return
    const z = nextScalpChartZ(widgetsRef.current)
    if (layout.z >= z - 1) return
    onChartLayoutChange(widgetId, { ...layout, z })
  }

  useEffect(() => {
    const finishDrag = (clientX: number, clientY: number) => {
      const session = dragRef.current
      const liveFloat = dragFloatRef.current
      dragRef.current = null
      dragFloatRef.current = null
      setDraggingChartId(null)
      setDragFloat(null)
      setHoverDock(null)
      if (!session?.moved) return
      const target = readScalpDockTarget(clientX, clientY)
      if (target) {
        const widget = widgetsRef.current.find((item) => item.id === session.chartId)
        const size =
          widget && isScalpNarrowOverlayKind(widget.kind)
            ? defaultScalpTwapDockSize(target.side)
            : defaultScalpChartDockSize(target.side)
        onChartLayoutChangeRef.current(session.chartId, {
          mode: 'dock',
          orderbookId: target.orderbookId,
          side: target.side,
          size,
        })
        return
      }
      const workspace = workspaceRef.current?.getBoundingClientRect()
      if (!workspace || !liveFloat) return
      const dragged = widgetsRef.current.find((widget) => widget.id === session.chartId)
      const mins = floatMinsForWidget(dragged)
      onChartLayoutChangeRef.current(
        session.chartId,
        clampScalpChartFloatLayout(
          { ...liveFloat, z: nextScalpChartZ(widgetsRef.current) },
          { width: workspace.width, height: workspace.height },
          mins.minW,
          mins.minH,
        ),
      )
    }

    const onMove = (event: PointerEvent) => {
      const session = dragRef.current
      const workspace = workspaceRef.current?.getBoundingClientRect()
      if (!session || !workspace) return
      const dx = event.clientX - session.startX
      const dy = event.clientY - session.startY
      if (!session.moved && Math.hypot(dx, dy) < 4) return
      session.moved = true
      setDraggingChartId(session.chartId)
      const next: ScalpChartFloatLayout = {
        mode: 'float',
        x: event.clientX - workspace.left - session.offsetX,
        y: event.clientY - workspace.top - session.offsetY,
        w: session.width,
        h: session.height,
        z: 50,
      }
      dragFloatRef.current = next
      setDragFloat(next)
      setHoverDock(readScalpDockTarget(event.clientX, event.clientY))
    }

    const onUp = (event: PointerEvent) => {
      if (!dragRef.current) return
      finishDrag(event.clientX, event.clientY)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [])

  const onHeaderPointerDown = (chartId: string, event: ReactPointerEvent<HTMLElement>, origin: DOMRect) => {
    event.preventDefault()
    dragRef.current = {
      chartId,
      offsetX: event.clientX - origin.left,
      offsetY: event.clientY - origin.top,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      width: origin.width,
      height: origin.height,
    }
    focusOverlay(chartId)
  }

  const resizeDock = (chart: ScalpWidget, side: ScalpChartDockSide, nextSize: number) => {
    const layout = chart.chartLayout
    if (layout?.mode !== 'dock') return
    const min =
      side === 'left' || side === 'right'
        ? isScalpNarrowOverlayKind(chart.kind)
          ? SCALP_TWAP_MIN_W
          : SCALP_CHART_MIN_W
        : isScalpNarrowOverlayKind(chart.kind)
          ? SCALP_TWAP_MIN_H
          : SCALP_CHART_MIN_H
    onChartLayoutChange(chart.id, { ...layout, size: Math.max(min, nextSize) })
  }

  return (
    <div ref={workspaceRef} className="relative h-full min-h-0 w-full overflow-hidden">
      {orderbooks.length > 0 ? (
        <div className="flex h-full min-h-0 w-full overflow-x-auto gap-1">
          {orderbooks.map((orderbook) => {
            const top = listDockedScalpCharts(widgets, orderbook.id, 'top', draggingChartId)
            const bottom = listDockedScalpCharts(widgets, orderbook.id, 'bottom', draggingChartId)
            const left = listDockedScalpCharts(widgets, orderbook.id, 'left', draggingChartId)
            const right = listDockedScalpCharts(widgets, orderbook.id, 'right', draggingChartId)
            return (
              <div key={orderbook.id} className="flex h-full min-h-0 min-w-[180px] flex-1 flex-col">
                {top.map((chart) => (
                  <DockSlot
                    key={chart.id}
                    chart={chart}
                    axis="y"
                    onSlotEl={setSlotEl}
                    onResize={(size) => resizeDock(chart, 'top', size)}
                  />
                ))}
                <div className="flex min-h-0 flex-1">
                  {left.map((chart) => (
                    <DockSlot
                      key={chart.id}
                      chart={chart}
                      axis="x"
                      onSlotEl={setSlotEl}
                      onResize={(size) => resizeDock(chart, 'left', size)}
                    />
                  ))}
                  <ScalpOrderbookPanel
                    widgetId={orderbook.id}
                    symbol={orderbook.symbol}
                    tradeBroker={orderbook.tradeBroker}
                    onRemove={() => onRemoveWidget(orderbook.id)}
                  />
                  {right.map((chart) => (
                    <DockSlot
                      key={chart.id}
                      chart={chart}
                      axis="x"
                      onSlotEl={setSlotEl}
                      onResize={(size) => resizeDock(chart, 'right', size)}
                    />
                  ))}
                </div>
                {bottom.map((chart) => (
                  <DockSlot
                    key={chart.id}
                    chart={chart}
                    axis="y"
                    onSlotEl={setSlotEl}
                    onResize={(size) => resizeDock(chart, 'bottom', size)}
                  />
                ))}
              </div>
            )
          })}
        </div>
      ) : null}

      {draggingChartId != null
        ? orderbooks.map((orderbook) => {
            const rect = orderbookRects[orderbook.id]
            if (!rect) return null
            return (
              <div
                key={`dock-${orderbook.id}`}
                className="absolute z-[100]"
                style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
              >
                <ScalpChartDockOverlay
                  orderbookId={orderbook.id}
                  activeSide={hoverDock?.orderbookId === orderbook.id ? hoverDock.side : null}
                />
              </div>
            )
          })
        : null}

      <div className="pointer-events-none absolute inset-0 z-20">
        {charts.map((chart) => {
          const dragging = chart.id === draggingChartId && dragFloat != null
          const layout = dragging ? dragFloat : chartWindowLayout(chart, slotRects[chart.id], workspaceSize)
          if (!layout) return null
          const dockLayout = chart.chartLayout?.mode === 'dock' ? chart.chartLayout : null
          const docked = !dragging && dockLayout != null
          return (
            <ScalpChartWindow
              key={chart.id}
              symbol={chart.symbol}
              layout={layout}
              dragging={dragging}
              docked={docked}
              dockSide={docked ? dockLayout.side : null}
              workspaceSize={workspaceSize}
              onRemove={() => onRemoveWidget(chart.id)}
              onFocus={() => focusOverlay(chart.id)}
              onHeaderPointerDown={(event, origin) => onHeaderPointerDown(chart.id, event, origin)}
              onLayoutChange={(next) => onChartLayoutChange(chart.id, next)}
              onDockResize={(size) => {
                if (!dockLayout) return
                resizeDock(chart, dockLayout.side, size)
              }}
            />
          )
        })}
        {twaps.map((twap) => {
          const dragging = twap.id === draggingChartId && dragFloat != null
          const layout = dragging ? dragFloat : chartWindowLayout(twap, slotRects[twap.id], workspaceSize)
          if (!layout) return null
          const dockLayout = twap.chartLayout?.mode === 'dock' ? twap.chartLayout : null
          const docked = !dragging && dockLayout != null
          return (
            <ScalpTwapWindow
              key={twap.id}
              symbol={twap.symbol}
              layout={layout}
              dragging={dragging}
              docked={docked}
              dockSide={docked ? dockLayout.side : null}
              workspaceSize={workspaceSize}
              onRemove={() => onRemoveWidget(twap.id)}
              onFocus={() => focusOverlay(twap.id)}
              onHeaderPointerDown={(event, origin) => onHeaderPointerDown(twap.id, event, origin)}
              onLayoutChange={(next) => onChartLayoutChange(twap.id, next)}
              onDockResize={(size) => {
                if (!dockLayout) return
                resizeDock(twap, dockLayout.side, size)
              }}
            />
          )
        })}
        {tapes.map((tape) => {
          const dragging = tape.id === draggingChartId && dragFloat != null
          const layout = dragging ? dragFloat : chartWindowLayout(tape, slotRects[tape.id], workspaceSize)
          if (!layout) return null
          const dockLayout = tape.chartLayout?.mode === 'dock' ? tape.chartLayout : null
          const docked = !dragging && dockLayout != null
          return (
            <ScalpTapeWindow
              key={tape.id}
              symbol={tape.symbol}
              filters={tape.tapeFilters ?? DEFAULT_TRADE_CARD_FILTERS}
              layout={layout}
              dragging={dragging}
              docked={docked}
              dockSide={docked ? dockLayout.side : null}
              workspaceSize={workspaceSize}
              onRemove={() => onRemoveWidget(tape.id)}
              onFocus={() => focusOverlay(tape.id)}
              onHeaderPointerDown={(event, origin) => onHeaderPointerDown(tape.id, event, origin)}
              onLayoutChange={(next) => onChartLayoutChange(tape.id, next)}
              onDockResize={(size) => {
                if (!dockLayout) return
                resizeDock(tape, dockLayout.side, size)
              }}
              onFiltersChange={(filters) => onTapeFiltersChange(tape.id, filters)}
            />
          )
        })}
      </div>
    </div>
  )
}

function DockSlot({
  chart,
  axis,
  onSlotEl,
  onResize,
}: {
  chart: ScalpWidget
  axis: 'x' | 'y'
  onSlotEl: (chartId: string, el: HTMLElement | null) => void
  onResize: (size: number) => void
}) {
  const layout = chart.chartLayout
  const size = layout?.mode === 'dock' ? layout.size : 320
  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const start = axis === 'x' ? event.clientX : event.clientY
    const startSize = size
    const side = layout?.mode === 'dock' ? layout.side : 'left'
    const onMove = (moveEvent: PointerEvent) => {
      const current = axis === 'x' ? moveEvent.clientX : moveEvent.clientY
      const delta = current - start
      const invert = side === 'right' || side === 'bottom'
      onResize(startSize + (invert ? -delta : delta))
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return (
    <div
      ref={(el) => onSlotEl(chart.id, el)}
      className={cn('relative shrink-0', axis === 'x' ? 'h-full' : 'w-full')}
      style={axis === 'x' ? { width: size } : { height: size }}
    >
      <div
        className={cn(
          'absolute z-10 bg-transparent',
          axis === 'x' ? 'top-0 h-full w-1.5 cursor-ew-resize' : 'left-0 h-1.5 w-full cursor-ns-resize',
          layout?.mode === 'dock' && layout.side === 'left' && 'right-0',
          layout?.mode === 'dock' && layout.side === 'right' && 'left-0',
          layout?.mode === 'dock' && layout.side === 'top' && 'bottom-0',
          layout?.mode === 'dock' && layout.side === 'bottom' && 'top-0',
        )}
        onPointerDown={startResize}
      />
    </div>
  )
}

function chartWindowLayout(
  widget: ScalpWidget,
  slot: SlotRect | undefined,
  workspaceSize: ScalpWorkspaceSize,
): ScalpChartFloatLayout | null {
  const layout = resolveScalpChartLayout(widget, 2)
  if (layout.mode === 'dock') {
    if (!slot || slot.w < 8 || slot.h < 8) return null
    return { mode: 'float', x: slot.x, y: slot.y, w: slot.w, h: slot.h, z: SCALP_DOCKED_CHART_Z }
  }
  if (workspaceSize.width <= 0 || workspaceSize.height <= 0) return layout
  const mins = floatMinsForWidget(widget)
  return clampScalpChartFloatLayout(layout, workspaceSize, mins.minW, mins.minH)
}

function floatMinsForWidget(widget: ScalpWidget | undefined): { minW: number; minH: number } {
  if (widget && isScalpNarrowOverlayKind(widget.kind)) {
    return { minW: SCALP_TWAP_MIN_W, minH: SCALP_TWAP_MIN_H }
  }
  return { minW: SCALP_CHART_MIN_W, minH: SCALP_CHART_MIN_H }
}
