import { useCallback, useEffect, useRef, useState } from 'react'
import { ScalpingOrderbookCanvas, type ScalpingOrderbookCanvasHandle } from '@/pages/Scalping/ScalpingOrderbookCanvas'
import { mergeScalpingOrderbookTradeClusters } from '@/pages/Scalping/scalping-orderbook-draw'
import {
  appendScalpingOrderbookClusterTrades,
  resolveScalpingOrderbookClusterTradeKeepMs,
} from '@/pages/Scalping/scalping-orderbook-clusters'
import {
  defaultCryptoScalpingOrderbookTickerSettings,
  getScalpingOrderbookTickerSettings,
  loadScalpingOrderbookSettingsMap,
  upsertScalpingOrderbookTickerSettings,
} from '@/pages/Scalping/scalping-orderbook-settings'
import type {
  ScalpingOrderbookBook,
  ScalpingOrderbookTrade,
  ScalpingOrderbookTradeCluster,
} from '@/pages/Scalping/scalping-orderbook-types'
import { subscribePerpDexOrderbook } from './perpdex-orderbook'
import { fetchPerpDexTradesSeed, subscribePerpDexTrades, type PerpDexTapeTrade } from './perpdex-trades'

const MAX_TRADES = 4000

interface PerpDexOrderbookWidgetProps {
  /** Биржа ноги */
  exchange: string
  /** Базовый тикер */
  ticker: string
  /** Рынок ноги */
  quoteSymbol?: string
}

/**
 * Скальперский стакан ноги PerpDex без торговых кликов.
 */
export function PerpDexOrderbookWidget({ exchange, ticker, quoteSymbol }: PerpDexOrderbookWidgetProps) {
  const canvasRef = useRef<ScalpingOrderbookCanvasHandle | null>(null)
  const bookRef = useRef<ScalpingOrderbookBook | null>(null)
  const tradesRef = useRef<ScalpingOrderbookTrade[]>([])
  const clustersRef = useRef<ScalpingOrderbookTradeCluster[]>([])
  const seenTradeIdsRef = useRef<Set<string>>(new Set())
  const symbol = quoteSymbol?.trim() || ticker
  const settingsKey = `${exchange}:${symbol}`
  const [emptyMessage, setEmptyMessage] = useState<string | undefined>('Подключение…')
  const [settings, setSettings] = useState(() => {
    return getScalpingOrderbookTickerSettings(
      loadScalpingOrderbookSettingsMap(),
      settingsKey,
      defaultCryptoScalpingOrderbookTickerSettings,
    )
  })
  const aggregateMs = settings.ticksAggregateMs
  const clusterKeepMs = resolveScalpingOrderbookClusterTradeKeepMs(settings.clusterBucketMs)

  const onBookCompressionChange = useCallback(
    (next: number) => {
      const current = getScalpingOrderbookTickerSettings(
        loadScalpingOrderbookSettingsMap(),
        settingsKey,
        defaultCryptoScalpingOrderbookTickerSettings,
      )
      setSettings(
        upsertScalpingOrderbookTickerSettings(settingsKey, {
          ...current,
          bookCompression: next,
        }),
      )
    },
    [settingsKey],
  )

  const paint = useCallback(() => {
    canvasRef.current?.applySnapshot({
      book: bookRef.current,
      clusters: clustersRef.current,
      trades: tradesRef.current,
      playheadMs: Date.now(),
    })
  }, [])

  useEffect(() => {
    bookRef.current = null
    tradesRef.current = []
    clustersRef.current = []
    seenTradeIdsRef.current = new Set()
    setEmptyMessage('Подключение…')
    const abort = new AbortController()

    const pushTrades = (batch: readonly PerpDexTapeTrade[]) => {
      const fresh: ScalpingOrderbookTrade[] = []
      for (const trade of batch) {
        if (seenTradeIdsRef.current.has(trade.id)) continue
        seenTradeIdsRef.current.add(trade.id)
        fresh.push({
          timeMs: trade.timeMs,
          price: trade.price,
          qty: trade.qty,
          quoteQty: trade.quoteQty,
          side: trade.side,
        })
      }
      if (fresh.length === 0) return
      tradesRef.current = appendScalpingOrderbookClusterTrades(tradesRef.current, fresh, {
        keepMs: clusterKeepMs,
        maxCount: MAX_TRADES,
      })
      clustersRef.current = mergeScalpingOrderbookTradeClusters(clustersRef.current, fresh, aggregateMs)
    }

    const unsubBook = subscribePerpDexOrderbook(exchange, symbol, (book) => {
      bookRef.current = book
      setEmptyMessage(undefined)
      paint()
    })
    const unsubTrades = subscribePerpDexTrades(exchange, symbol, (batch) => {
      pushTrades(batch)
      paint()
    })
    void fetchPerpDexTradesSeed(exchange, symbol, abort.signal)
      .then((seed) => {
        if (abort.signal.aborted || seed.length === 0) return
        pushTrades(seed)
        paint()
      })
      .catch(() => undefined)

    return () => {
      abort.abort()
      unsubBook()
      unsubTrades()
    }
  }, [aggregateMs, clusterKeepMs, exchange, paint, symbol])

  return (
    <section className="relative flex h-full min-h-0 flex-col overflow-hidden bg-card">
      <div className="flex shrink-0 items-center justify-between border-b border-border px-2 py-1 text-xs">
        <span className="font-medium">{exchange}</span>
        <span className="tabular-nums text-muted-foreground">{symbol}</span>
      </div>
      <div className="relative min-h-0 flex-1">
        <ScalpingOrderbookCanvas
          ref={canvasRef}
          resetKey={settingsKey}
          emptyMessage={emptyMessage}
          noBookMessage="Нет данных стакана"
          loadingMessage="Загрузка стакана…"
          theme="css"
          bookVolumeUnit="notional"
          tapeVolumeUnit={settings.ticksVolumeUnit}
          volumeGoldMax={settings.volumeRowFill}
          largeVolume1={settings.largeVolume1}
          largeVolume2={settings.largeVolume2}
          ticksMinLots={settings.ticksMinLots}
          ticksHideFiltered={settings.ticksHideFiltered}
          bookQtyFormat={settings.bookQtyFormat}
          tapeQtyFormat={settings.tapeQtyFormat}
          avgVolumeWindowSec={settings.avgVolumeWindowSec}
          bookCompression={settings.bookCompression}
          onBookCompressionChange={onBookCompressionChange}
          useWebGl={settings.useWebGl}
          showClusterColumns={false}
          className="absolute inset-0"
        />
      </div>
    </section>
  )
}
