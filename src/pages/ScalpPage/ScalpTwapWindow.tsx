import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { getAlorRefreshToken } from '@/api/alor-client'
import { AlorTokenSetupGuide } from '@/components/AlorTokenSetupGuide'
import {
  fetchAlorAlltrades,
  subscribeAlorAlltrades,
} from '@/ClusterChart/cluster-chart-alor-data'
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
import { groupScalpTwapTableRows, type ScalpTwapTableGroup } from '@/pages/ScalpPage/scalp-twap-table'
import { ScalpWidgetHeader } from '@/pages/ScalpPage/ScalpWidgetHeader'
import type { ScalpChartDockSide, ScalpChartFloatLayout } from '@/pages/ScalpPage/scalp-workspace-storage'

const TRADE_SEED_LOOKBACK_MS = 2 * 60 * 60_000
const MAX_TRADES = 20_000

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
  const seenIdsRef = useRef<Set<string>>(new Set())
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
    seenIdsRef.current = new Set()
    setGroups([])

    if (tokenMissing) {
      setStatus('Нужен токен Alor')
      return
    }

    setStatus('Загрузка ленты…')
    const abort = new AbortController()

    const pushTrade = (trade: AlorMoexAlltrade) => {
      const mapped = mapScalpTwapTrade(trade)
      if (!mapped) return
      const id = mapped.id?.trim() ?? ''
      if (id) {
        if (seenIdsRef.current.has(id)) return
        seenIdsRef.current.add(id)
      }
      const next = [...tradesRef.current, mapped]
      next.sort((a, b) => a.timeMs - b.timeMs)
      tradesRef.current = next.slice(-MAX_TRADES)
    }

    const tradesSub = subscribeAlorAlltrades(symbol).subscribe({
      next: (trade: AlorMoexAlltrade) => {
        pushTrade(trade)
        setStatus('')
        bumpRows()
      },
      error: () => {
        setStatus('Не удалось получить ленту')
      },
    })

    const fromSec = Math.floor((Date.now() - TRADE_SEED_LOOKBACK_MS) / 1000)
    void fetchAlorAlltrades(symbol, { fromSec, descending: false, signal: abort.signal })
      .then((seed) => {
        if (abort.signal.aborted) return
        for (const trade of seed) pushTrade(trade)
        setStatus('')
        bumpRows()
      })
      .catch(() => {
        if (!abort.signal.aborted) setStatus('Не удалось загрузить историю')
      })

    return () => {
      abort.abort()
      tradesSub.unsubscribe()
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

/**
 * Alor alltrade → сделка для tape-детектора TWAP.
 */
function mapScalpTwapTrade(trade: AlorMoexAlltrade): ClusterChartTrade | null {
  const timeMs = Number(trade.timestamp)
  const price = Number(trade.price)
  const qty = Number(trade.qty)
  if (!(Number.isFinite(timeMs) && timeMs > 0)) return null
  if (!(Number.isFinite(price) && price > 0)) return null
  if (!(Number.isFinite(qty) && qty > 0)) return null
  const idRaw = trade.id
  const id =
    typeof idRaw === 'string' && idRaw.trim() !== ''
      ? idRaw.trim()
      : typeof idRaw === 'number' && Number.isSafeInteger(idRaw)
        ? String(idRaw)
        : undefined
  const out: ClusterChartTrade = {
    timeMs,
    price,
    qty,
    quoteQty: qty * price,
    side: trade.side === 'sell' ? 'sell' : 'buy',
  }
  if (id != null) out.id = id
  return out
}
