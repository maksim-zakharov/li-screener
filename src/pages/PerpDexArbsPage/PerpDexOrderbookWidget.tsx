import { useCallback, useEffect, useRef, useState } from 'react'
import { ScalpingOrderbookCanvas, type ScalpingOrderbookCanvasHandle } from '@/pages/Scalping/ScalpingOrderbookCanvas'
import {
  defaultCryptoScalpingOrderbookTickerSettings,
  getScalpingOrderbookTickerSettings,
  loadScalpingOrderbookSettingsMap,
} from '@/pages/Scalping/scalping-orderbook-settings'
import type { ScalpingOrderbookBook } from '@/pages/Scalping/scalping-orderbook-types'
import { subscribePerpDexOrderbook } from './perpdex-orderbook'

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
  const symbol = quoteSymbol?.trim() || ticker
  const settingsKey = `${exchange}:${symbol}`
  const [emptyMessage, setEmptyMessage] = useState<string | undefined>('Подключение…')
  const [settings] = useState(() => {
    return getScalpingOrderbookTickerSettings(
      loadScalpingOrderbookSettingsMap(),
      settingsKey,
      defaultCryptoScalpingOrderbookTickerSettings,
    )
  })

  const paint = useCallback(() => {
    canvasRef.current?.applySnapshot({
      book: bookRef.current,
      clusters: [],
      trades: [],
      playheadMs: Date.now(),
    })
  }, [])

  useEffect(() => {
    bookRef.current = null
    setEmptyMessage('Подключение…')
    const unsub = subscribePerpDexOrderbook(exchange, symbol, (book) => {
      bookRef.current = book
      setEmptyMessage(undefined)
      paint()
    })
    return () => {
      unsub()
    }
  }, [exchange, paint, symbol])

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
          useWebGl={settings.useWebGl}
          showClusterColumns={false}
          className="absolute inset-0"
        />
      </div>
    </section>
  )
}
