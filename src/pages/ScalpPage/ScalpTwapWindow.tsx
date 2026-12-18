import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { getAlorRefreshToken } from '@/api/alor-client'
import { AlorTokenSetupGuide } from '@/components/AlorTokenSetupGuide'
import { subscribeAlorAlltrades } from '@/ClusterChart/cluster-chart-alor-data'
import {
  mapAlorAlltradeToClusterChartTrade,
  mergeClusterChartTrades,
} from '@/ClusterChart/cluster-chart-today'
import type { ClusterChartTrade } from '@/ClusterChart/cluster-chart-types'
import { ClusterTapeTwapDetector } from '@/ClusterChart/cluster-tape-twap-detect'
import type { AlorMoexAlltrade } from '@/ClusterChart/alor-moex-types'
import { cn } from '@/lib/utils'
import {
  clampScalpChartFloatLayout,
  SCALP_TWAP_MIN_H,
  SCALP_TWAP_MIN_W,
  type ScalpWorkspaceSize,
} from '@/pages/ScalpPage/scalp-chart-layout'
import { ScalpTwapCanvas } from '@/pages/ScalpPage/ScalpTwapCanvas'
import { fetchScalpTwapDayTrades } from '@/pages/ScalpPage/scalp-twap-day-trades'
import { groupScalpTwapTableRows, type ScalpTwapTableGroup } from '@/pages/ScalpPage/scalp-twap-table'
import { ScalpWidgetHeader } from '@/pages/ScalpPage/ScalpWidgetHeader'
import type { ScalpChartDockSide, ScalpChartFloatLayout } from '@/pages/ScalpPage/scalp-workspace-storage'

interface ScalpTwapWindowProps {
  /** Тикер */
  symbol: string
  /** Геометрия окна */
  layout: ScalpChartFloatLayout
  /** Окно сейчас тащат */
  dragging: boolean
  /** Пристыкованный TWAP тянется сплиттером, не уголком */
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
  /** Ресайз пристыкованного TWAP */
  onDockResize: (size: number) => void
}

/**
 * Плавающее / пристыкованное окно TWAP. Драг только за шапку.
 */
export function ScalpTwapWindow({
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
}: ScalpTwapWindowProps) {
  const rootRef = useRef<HTMLElement | null>(null)
  const detectorRef = useRef(new ClusterTapeTwapDetector())
  const tradesRef = useRef<ClusterChartTrade[]>([])
  const [groups, setGroups] = useState<ScalpTwapTableGroup[]>([])
  const [status, setStatus] = useState('Подключение…')
  const tokenMissing = !getAlorRefreshToken()

  const bumpRows = useCallback(() => {
    detectorRef.current.sync(tradesRef.current)
    setGroups(groupScalpTwapTableRows(detectorRef.current.snapshotTapeRows()))
  }, [])

  useEffect(() => {
    detectorRef.current.reset()
    tradesRef.current = []
    setGroups([])

    if (tokenMissing) {
      setStatus('Нужен токен Alor')
      return
    }

    setStatus('Загрузка дня…')
    const abort = new AbortController()
    let seedReady = false
    const wsBuffer: ClusterChartTrade[] = []
    let rafId = 0

    const scheduleBump = () => {
      if (rafId) return
      rafId = requestAnimationFrame(() => {
        rafId = 0
        bumpRows()
      })
    }

    const applySeed = (trades: readonly ClusterChartTrade[]) => {
      tradesRef.current = mergeClusterChartTrades(trades, wsBuffer)
      scheduleBump()
    }

    const applyLiveTrade = (mapped: ClusterChartTrade) => {
      wsBuffer.push(mapped)
      tradesRef.current = mergeClusterChartTrades(tradesRef.current, [mapped])
      scheduleBump()
    }

    const tradesSub = subscribeAlorAlltrades(symbol).subscribe({
      next: (trade: AlorMoexAlltrade) => {
        const mapped = mapAlorAlltradeToClusterChartTrade(trade)
        if (!mapped) return
        if (!seedReady) {
          wsBuffer.push(mapped)
          return
        }
        applyLiveTrade(mapped)
      },
      error: () => {
        setStatus('Не удалось получить ленту')
      },
    })

    void fetchScalpTwapDayTrades(symbol, {
      signal: abort.signal,
      onChunk: (trades) => {
        if (abort.signal.aborted) return
        applySeed(trades)
        if (!seedReady) {
          seedReady = true
        }
      },
    })
      .then((seed) => {
        if (abort.signal.aborted) return
        seedReady = true
        applySeed(seed)
        setStatus('')
      })
      .catch(() => {
        if (!abort.signal.aborted) setStatus('Не удалось загрузить историю')
      })

    return () => {
      abort.abort()
      tradesSub.unsubscribe()
      if (rafId) cancelAnimationFrame(rafId)
    }
  }, [bumpRows, symbol, tokenMissing])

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
      onLayoutChange(
        clampScalpChartFloatLayout(
          {
            ...start,
            w: Math.max(SCALP_TWAP_MIN_W, start.w + (moveEvent.clientX - startX)),
            h: Math.max(SCALP_TWAP_MIN_H, start.h + (moveEvent.clientY - startY)),
          },
          workspaceSize,
        ),
      )
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const empty = groups.length === 0
  const emptyText = tokenMissing ? '' : status || (empty ? 'Нет TWAP' : '')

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
        closeLabel={`Закрыть TWAP ${symbol}`}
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
        {tokenMissing ? (
          <div className="h-full overflow-auto p-3">
            <p className="mb-2 text-sm text-foreground">Нужен Alor refresh token</p>
            <AlorTokenSetupGuide />
          </div>
        ) : (
          <ScalpTwapCanvas groups={groups} emptyText={emptyText} />
        )}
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
