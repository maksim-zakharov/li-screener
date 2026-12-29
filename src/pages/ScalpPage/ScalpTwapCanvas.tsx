import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  parseClusterChartTwapTargetVolume,
  readClusterChartTwapTargetVolumeForSymbol,
  CLUSTER_CHART_TWAP_TARGET_VOLUME_STORAGE_KEY,
} from '@/ClusterChart/cluster-chart-twap-filter'
import {
  clampScalpTwapScroll,
  drawScalpTwapCanvas,
  resolveScalpTwapCanvasTheme,
  SCALP_TWAP_ROW_H,
} from '@/pages/ScalpPage/scalp-twap-canvas-draw'
import {
  readScalpTwapColumnVisibility,
  SCALP_TWAP_COLUMNS_CHANGE_EVENT,
  SCALP_TWAP_COLUMNS_STORAGE_KEY,
  type ScalpTwapColumnVisibility,
} from '@/pages/ScalpPage/scalp-twap-columns'
import {
  flattenScalpTwapTableGroups,
  reverseScalpTwapTableGroupsNewestFirst,
  type ScalpTwapTableGroup,
} from '@/pages/ScalpPage/scalp-twap-table'

interface ScalpTwapCanvasProps {
  /** Тикер — для целевой суммы TWAP */
  symbol: string
  /** Группы роботов */
  groups: readonly ScalpTwapTableGroup[]
  /** Текст, если списка нет */
  emptyText: string
}

/**
 * Canvas-таблица TWAP: шапка, цветные строки, шаг серии.
 */
export function ScalpTwapCanvas({ symbol, groups, emptyText }: ScalpTwapCanvasProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const scrollRef = useRef(0)
  const stickToTopRef = useRef(true)
  const dragRef = useRef<{ startY: number; startScroll: number } | null>(null)
  const groupsRef = useRef(groups)
  const emptyRef = useRef(emptyText)
  const symbolRef = useRef(symbol)
  const [columns, setColumns] = useState<ScalpTwapColumnVisibility>(() => readScalpTwapColumnVisibility())
  const [targetSum, setTargetSum] = useState(() =>
    parseClusterChartTwapTargetVolume(readClusterChartTwapTargetVolumeForSymbol(symbol)),
  )
  const columnsRef = useRef(columns)
  const targetSumRef = useRef(targetSum)

  useEffect(() => {
    groupsRef.current = groups
    emptyRef.current = emptyText
    symbolRef.current = symbol
    columnsRef.current = columns
    targetSumRef.current = targetSum
    paintScalpTwapCanvas({
      wrap: wrapRef.current,
      canvas: canvasRef.current,
      groups,
      emptyText,
      columns,
      targetSum,
      scrollRef,
      stickToTopRef,
    })
  }, [columns, emptyText, groups, symbol, targetSum])

  useEffect(() => {
    setTargetSum(parseClusterChartTwapTargetVolume(readClusterChartTwapTargetVolumeForSymbol(symbol)))
  }, [symbol])

  useEffect(() => {
    const syncFromStorage = () => {
      setColumns(readScalpTwapColumnVisibility())
      setTargetSum(
        parseClusterChartTwapTargetVolume(readClusterChartTwapTargetVolumeForSymbol(symbolRef.current)),
      )
    }
    const onStorage = (event: StorageEvent) => {
      if (
        event.key == null ||
        event.key === SCALP_TWAP_COLUMNS_STORAGE_KEY ||
        event.key === CLUSTER_CHART_TWAP_TARGET_VOLUME_STORAGE_KEY
      ) {
        syncFromStorage()
      }
    }
    window.addEventListener(SCALP_TWAP_COLUMNS_CHANGE_EVENT, syncFromStorage)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(SCALP_TWAP_COLUMNS_CHANGE_EVENT, syncFromStorage)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  useEffect(() => {
    if (!columns.remaining && !columns.eta) return
    const timer = window.setInterval(() => {
      paintScalpTwapCanvas({
        wrap: wrapRef.current,
        canvas: canvasRef.current,
        groups: groupsRef.current,
        emptyText: emptyRef.current,
        columns: columnsRef.current,
        targetSum: targetSumRef.current,
        scrollRef,
        stickToTopRef,
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [columns.eta, columns.remaining])

  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return
    const paint = () => {
      paintScalpTwapCanvas({
        wrap,
        canvas,
        groups: groupsRef.current,
        emptyText: emptyRef.current,
        columns: columnsRef.current,
        targetSum: targetSumRef.current,
        scrollRef,
        stickToTopRef,
      })
    }
    const observer = new ResizeObserver(paint)
    observer.observe(wrap)
    const onWheelNative = (event: WheelEvent) => {
      event.preventDefault()
      applyScalpTwapScroll({
        wrap,
        canvas,
        next: scrollRef.current + event.deltaY,
        groups: groupsRef.current,
        emptyText: emptyRef.current,
        columns: columnsRef.current,
        targetSum: targetSumRef.current,
        scrollRef,
        stickToTopRef,
      })
    }
    canvas.addEventListener('wheel', onWheelNative, { passive: false })
    return () => {
      observer.disconnect()
      canvas.removeEventListener('wheel', onWheelNative)
    }
  }, [])

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { startY: event.clientY, startScroll: scrollRef.current }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!drag || !wrap || !canvas) return
    applyScalpTwapScroll({
      wrap,
      canvas,
      next: drag.startScroll - (event.clientY - drag.startY),
      groups: groupsRef.current,
      emptyText: emptyRef.current,
      columns: columnsRef.current,
      targetSum: targetSumRef.current,
      scrollRef,
      stickToTopRef,
    })
  }

  const onPointerUp = () => {
    dragRef.current = null
  }

  return (
    <div ref={wrapRef} className="absolute inset-0">
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
    </div>
  )
}

interface PaintScalpTwapCanvasParams {
  /** Обёртка */
  wrap: HTMLDivElement | null
  /** Canvas */
  canvas: HTMLCanvasElement | null
  /** Группы */
  groups: readonly ScalpTwapTableGroup[]
  /** Пустой текст */
  emptyText: string
  /** Видимость колонок */
  columns: ScalpTwapColumnVisibility
  /** Целевая сумма тикера */
  targetSum: number
  /** Текущий scroll */
  scrollRef: { current: number }
  /** Липнуть к верху, где новые строки */
  stickToTopRef: { current: boolean }
}

/**
 * Рисует таблицу роботов: новые сверху, при stick — держим верх.
 */
function paintScalpTwapCanvas({
  wrap,
  canvas,
  groups,
  emptyText,
  columns,
  targetSum,
  scrollRef,
  stickToTopRef,
}: PaintScalpTwapCanvasParams): void {
  if (!wrap || !canvas) return
  const rows = flattenScalpTwapTableGroups(reverseScalpTwapTableGroupsNewestFirst(groups))
  const viewH = wrap.clientHeight
  if (stickToTopRef.current) {
    scrollRef.current = 0
  } else {
    scrollRef.current = clampScalpTwapScroll(scrollRef.current, rows.length, viewH)
  }
  drawScalpTwapCanvas(canvas, rows, scrollRef.current, emptyText, resolveScalpTwapCanvasTheme(wrap), {
    columns,
    targetSum,
    nowMs: Date.now(),
  })
}

interface ApplyScalpTwapScrollParams extends PaintScalpTwapCanvasParams {
  /** Новый scrollTop */
  next: number
}

/**
 * Сдвигает список и перерисовывает canvas.
 */
function applyScalpTwapScroll({ next, ...paintParams }: ApplyScalpTwapScrollParams): void {
  const wrap = paintParams.wrap
  if (!wrap) return
  const rows = flattenScalpTwapTableGroups(reverseScalpTwapTableGroupsNewestFirst(paintParams.groups))
  paintParams.scrollRef.current = clampScalpTwapScroll(next, rows.length, wrap.clientHeight)
  paintParams.stickToTopRef.current = paintParams.scrollRef.current < SCALP_TWAP_ROW_H
  paintScalpTwapCanvas(paintParams)
}
