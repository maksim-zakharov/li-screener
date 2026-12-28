import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Orderbook } from 'alor-api'
import { getAlorRefreshToken } from '@/api/alor-client'
import { AlorTokenSetupGuide } from '@/components/AlorTokenSetupGuide'
import {
  fetchAlorAlltrades,
  subscribeAlorAlltrades,
  subscribeAlorOrderbook,
} from '@/ClusterChart/cluster-chart-alor-data'
import { fetchMoexSecurityMinstep, getSecurity } from '@/ClusterChart/cluster-chart-moex-meta'
import {
  parseMoexPnlScaleFromSecurity,
  type MoexPnlScale,
} from '@/ClusterChart/cluster-chart-pnl-scale'
import type { AlorMoexAlltrade } from '@/ClusterChart/alor-moex-types'
import { cn } from '@/lib/utils'
import { ScalpingOrderbookCanvas, type ScalpingOrderbookCanvasHandle } from '@/pages/Scalping/ScalpingOrderbookCanvas'
import {
  buildScalpCassandraPnlBand,
  buildScalpCassandraPositionBar,
  resolveScalpCassandraBookPosition,
} from '@/pages/ScalpPage/scalp-cassandra-position'
import { useCassandraPositions } from '@/trade/cassandra-trade/useCassandraPositionsSync'
import { ScalpingOrderbookSettingsControls } from '@/pages/Scalping/ScalpingOrderbookSettingsControls'
import { mergeScalpingOrderbookTradeClusters } from '@/pages/Scalping/scalping-orderbook-draw'
import {
  getScalpingOrderbookTickerSettings,
  loadScalpingOrderbookSettingsMap,
  upsertScalpingOrderbookTickerSettings,
  type ScalpingOrderbookTickerSettings,
} from '@/pages/Scalping/scalping-orderbook-settings'
import type {
  ScalpingOrderbookBook,
  ScalpingOrderbookTrade,
  ScalpingOrderbookTradeCluster,
} from '@/pages/Scalping/scalping-orderbook-types'
import { ScalpWidgetHeader } from '@/pages/ScalpPage/ScalpWidgetHeader'
import {
  scalpTradeBrokerHeaderLabel,
  type ScalpTradeBroker,
} from '@/pages/ScalpPage/scalp-trade-broker'

const TRADE_SEED_LOOKBACK_MS = 15 * 60_000
const MAX_TRADES = 4000

interface ScalpOrderbookPanelProps {
  /** Id виджета */
  widgetId: string
  /** Тикер */
  symbol: string
  /** Брокер торговли */
  tradeBroker: ScalpTradeBroker
  /** Закрыть виджет */
  onRemove: () => void
}

/**
 * Live скальперский стакан MOEX: Alor WS + canvas-виджет.
 */
export function ScalpOrderbookPanel({
  widgetId,
  symbol,
  tradeBroker,
  onRemove,
}: ScalpOrderbookPanelProps) {
  const canvasRef = useRef<ScalpingOrderbookCanvasHandle | null>(null)
  const bookRef = useRef<ScalpingOrderbookBook | null>(null)
  const tradesRef = useRef<ScalpingOrderbookTrade[]>([])
  const clustersRef = useRef<ScalpingOrderbookTradeCluster[]>([])
  const seenTradeIdsRef = useRef<Set<string>>(new Set())
  const [priceTick, setPriceTick] = useState<number | null>(null)
  const [emptyMessage, setEmptyMessage] = useState<string | undefined>('Подключение…')
  const [settings, setSettings] = useState<ScalpingOrderbookTickerSettings>(() =>
    getScalpingOrderbookTickerSettings(loadScalpingOrderbookSettingsMap(), symbol),
  )
  const tokenMissing = !getAlorRefreshToken()
  const aggregateMs = settings.ticksAggregateMs
  const cassandraPositions = useCassandraPositions(true)
  const cassandraBookPosition = useMemo(() => {
    if (tradeBroker !== 'cassandra') {
      return null
    }
    return resolveScalpCassandraBookPosition(cassandraPositions, symbol)
  }, [tradeBroker, cassandraPositions, symbol])
  const [pnlScale, setPnlScale] = useState<MoexPnlScale | null>(null)

  const paint = useCallback(() => {
    canvasRef.current?.applySnapshot({
      book: bookRef.current,
      clusters: clustersRef.current,
      trades: tradesRef.current,
      playheadMs: Date.now(),
    })
  }, [])

  const resolvePositionBar = useCallback(
    (book: ScalpingOrderbookBook | null) => {
      return buildScalpCassandraPositionBar(cassandraBookPosition, book, pnlScale)
    },
    [cassandraBookPosition, pnlScale],
  )

  const resolvePositionPnlBand = useCallback(
    (book: ScalpingOrderbookBook | null) => {
      return buildScalpCassandraPnlBand(cassandraBookPosition, book)
    },
    [cassandraBookPosition],
  )

  const onSettingsChange = useCallback((next: ScalpingOrderbookTickerSettings) => {
    setSettings(next)
  }, [])

  const onBookCompressionChange = useCallback(
    (next: number) => {
      setSettings(upsertScalpingOrderbookTickerSettings(symbol, { bookCompression: next }))
    },
    [symbol],
  )

  useEffect(() => {
    setSettings(getScalpingOrderbookTickerSettings(loadScalpingOrderbookSettingsMap(), symbol))
  }, [symbol])

  useEffect(() => {
    if (tradeBroker !== 'cassandra') {
      setPnlScale(null)
      return
    }
    let cancelled = false
    void getSecurity(symbol).then((row) => {
      if (!cancelled) {
        setPnlScale(parseMoexPnlScaleFromSecurity(row))
      }
    })
    return () => {
      cancelled = true
    }
  }, [symbol, tradeBroker])

  useEffect(() => {
    canvasRef.current?.applySnapshot({})
  }, [cassandraBookPosition, pnlScale])

  useEffect(() => {
    let cancelled = false
    setPriceTick(null)
    void fetchMoexSecurityMinstep(symbol).then((tick) => {
      if (!cancelled) setPriceTick(tick)
    })
    return () => {
      cancelled = true
    }
  }, [symbol])

  useEffect(() => {
    if (tokenMissing) {
      setEmptyMessage('Нужен токен Alor')
      return
    }

    bookRef.current = null
    tradesRef.current = []
    clustersRef.current = []
    seenTradeIdsRef.current = new Set()
    setEmptyMessage('Подключение…')

    const bookSub = subscribeAlorOrderbook(symbol, settings.moexOrderbookDepth ?? 50).subscribe({
      next: (book: Orderbook) => {
        const mapped = mapAlorOrderbook(book)
        bookRef.current = mapped
        setEmptyMessage(undefined)
        paint()
      },
      error: () => {
        setEmptyMessage('Не удалось получить стакан')
      },
    })

    const tradesSub = subscribeAlorAlltrades(symbol).subscribe({
      next: (trade: AlorMoexAlltrade) => {
        pushTrade(trade, true)
      },
      error: () => {
        // лента не критична для стакана
      },
    })

    const abort = new AbortController()
    const fromSec = Math.floor((Date.now() - TRADE_SEED_LOOKBACK_MS) / 1000)
    void fetchAlorAlltrades(symbol, { fromSec, descending: false, signal: abort.signal })
      .then((rows) => {
        if (abort.signal.aborted) return
        for (const trade of rows) {
          pushTrade(trade, false)
        }
        clustersRef.current = mergeScalpingOrderbookTradeClusters([], tradesRef.current, aggregateMs)
        paint()
      })
      .catch(() => {
        // seed опционален
      })

    function pushTrade(trade: AlorMoexAlltrade, live: boolean) {
      const id = trade.id != null && String(trade.id) !== '' ? String(trade.id) : ''
      if (id) {
        if (seenTradeIdsRef.current.has(id)) return
        seenTradeIdsRef.current.add(id)
      }
      const mapped = mapAlorTrade(trade, live)
      tradesRef.current = [...tradesRef.current, mapped].slice(-MAX_TRADES)
      clustersRef.current = mergeScalpingOrderbookTradeClusters(
        clustersRef.current,
        [mapped],
        aggregateMs,
      )
      if (live) paint()
    }

    return () => {
      abort.abort()
      bookSub.unsubscribe()
      tradesSub.unsubscribe()
    }
  }, [symbol, tokenMissing, settings.moexOrderbookDepth, aggregateMs, paint])

  return (
    <section
      data-scalp-orderbook-id={widgetId}
      className="relative flex h-full min-h-0 min-w-[180px] flex-1 flex-col overflow-hidden border-r border-border bg-card last:border-r-0"
    >
      <ScalpWidgetHeader
        symbol={symbol}
        brokerLabel={scalpTradeBrokerHeaderLabel(tradeBroker)}
        closeLabel={`Закрыть стакан ${symbol}`}
        onRemove={onRemove}
      />
      <div className={cn('relative min-h-0 flex-1', tokenMissing && 'overflow-auto p-3')}>
        {tokenMissing ? (
          <AlorTokenSetupGuide />
        ) : (
          <ScalpingOrderbookCanvas
            ref={canvasRef}
            resetKey={symbol}
            emptyMessage={emptyMessage}
            noBookMessage="Нет данных стакана"
            loadingMessage="Загрузка стакана…"
            theme="css"
            bookVolumeUnit="lots"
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
            useWebGl={settings.useWebGl}
            showClusterColumns={settings.showClusterColumns}
            clusterBucketMs={settings.clusterBucketMs}
            onBookCompressionChange={onBookCompressionChange}
            bookCumulativeVolumes={settings.bookCumulativeVolumes === true}
            priceTick={priceTick}
            resolvePositionBar={tradeBroker === 'cassandra' ? resolvePositionBar : undefined}
            resolvePositionPnlBand={tradeBroker === 'cassandra' ? resolvePositionPnlBand : undefined}
            className="absolute inset-0"
          >
            <ScalpingOrderbookSettingsControls
              settingsKey={symbol}
              tickerLabel={symbol}
              onSettingsChange={onSettingsChange}
              showClusterColumns={settings.showClusterColumns}
            />
          </ScalpingOrderbookCanvas>
        )}
      </div>
    </section>
  )
}

function mapAlorOrderbook(book: Orderbook): ScalpingOrderbookBook {
  const mapSide = (side: Orderbook['bids'] | Orderbook['asks'] | undefined) =>
    (side ?? [])
      .map((row) => ({
        price: Number(row?.price),
        qty: Number(row?.volume),
      }))
      .filter((row) => Number.isFinite(row.price) && Number.isFinite(row.qty) && row.price > 0)

  return {
    bids: mapSide(book.bids).sort((a, b) => b.price - a.price),
    asks: mapSide(book.asks).sort((a, b) => a.price - b.price),
  }
}

function mapAlorTrade(trade: AlorMoexAlltrade, live: boolean): ScalpingOrderbookTrade {
  const qty = Number(trade.qty)
  const price = Number(trade.price)
  return {
    timeMs: live && trade.existing !== true ? Date.now() : trade.timestamp,
    price,
    qty,
    quoteQty: Number.isFinite(qty) && Number.isFinite(price) ? qty * price : 0,
    side: trade.side === 'sell' ? 'sell' : 'buy',
  }
}
