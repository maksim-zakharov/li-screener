import { useEffect, useRef, useState } from 'react'
import dayjs from 'dayjs'
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  TickMarkType,
  createChart,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts'
import {
  fetchAlorCandles,
  subscribeAlorCandles,
  upsertAlorCandleBar,
  type AlorCandleBar,
} from '@/api/alor-candles'
import {
  fetchOiHistoryByTicker,
  fetchOiRecentByTicker,
  getOiServiceToken,
  mergeOiHistoryPoints,
  type OiHistoryPoint,
} from '@/api/oi-service'
import { fetchMoexSecurityMinstep } from '@/ClusterChart/cluster-chart-moex-meta'
import { Tabs } from '@/components/ui/tabs'
import { UnderlineTabsList, UnderlineTabsTrigger } from '@/components/ui/underline-tabs'
import { cn } from '@/lib/utils'

const OI_TABS = ['SI-12.26', 'CNY-12.26', 'CNYRUBF', 'USDRUBF', 'EU-12.26', 'EURRUBF'] as const
type OiTabTicker = (typeof OI_TABS)[number]

/** Варианты ТФ для свечей (значение = Alor tf). */
const TF_OPTIONS = [
  { value: '60', label: '1м' },
  { value: '300', label: '5м' },
  { value: '900', label: '15м' },
  { value: '3600', label: '1ч' },
  { value: '14400', label: '4ч' },
  { value: 'D', label: 'D' },
] as const
type OiChartTf = (typeof TF_OPTIONS)[number]['value']

const SERIES_COLORS = {
  fizLong: '#22c55e',
  fizShort: '#16a34a',
  yurLong: '#3b82f6',
  yurShort: '#1d4ed8',
} as const

/** Цвет отрицательной дельты ОИ на гистограмме. */
const OI_DELTA_DOWN_COLOR = '#ef4444'

/** Интервал обновления последнего OI. */
const OI_POLL_INTERVAL_MS = 5_000

/**
 * Гистограмма дельты ОИ: каждый столбик = текущее − предыдущее.
 * Первая точка без предыдущего значения пропускается.
 */
function toOiDeltaHistogram(
  rows: readonly OiHistoryPoint[],
  pick: (row: OiHistoryPoint) => number,
  upColor: string,
): HistogramData<UTCTimestamp>[] {
  const out: HistogramData<UTCTimestamp>[] = []
  for (let i = 1; i < rows.length; i += 1) {
    const prev = pick(rows[i - 1]!)
    const curr = pick(rows[i]!)
    const delta = curr - prev
    out.push({
      time: rows[i]!.time as UTCTimestamp,
      value: delta,
      color: delta >= 0 ? upColor : OI_DELTA_DOWN_COLOR,
    })
  }
  return out
}

/** Unix sec → dayjs в локальной таймзоне браузера. */
function toLocalChartTime(time: Time): dayjs.Dayjs | null {
  if (typeof time !== 'number') {
    return null
  }
  return dayjs.unix(time)
}

/** Подпись кроссхейра в локальном времени. */
function formatOiChartCrosshairTime(time: Time): string {
  const date = toLocalChartTime(time)
  return date ? date.format('DD.MM.YYYY HH:mm') : ''
}

/** Подпись деления оси времени в локальном времени. */
function formatOiChartTickMark(time: Time, tickMarkType: TickMarkType): string | null {
  const date = toLocalChartTime(time)
  if (!date) {
    return null
  }
  switch (tickMarkType) {
    case TickMarkType.Year:
      return date.format('YYYY')
    case TickMarkType.Month:
      return date.format('MMM')
    case TickMarkType.DayOfMonth:
      return date.format('DD.MM')
    case TickMarkType.Time:
      return date.format('HH:mm')
    case TickMarkType.TimeWithSeconds:
      return date.format('HH:mm:ss')
    default:
      return date.format('DD.MM HH:mm')
  }
}

/** Число знаков после запятой по шагу цены (minstep из Alor). */
function priceDecimalsFromMinstep(step: number): number {
  if (!Number.isFinite(step) || step <= 0) {
    return 2
  }
  let e = 1
  let p = 0
  while (Math.round(step * e) / e !== step && p < 12) {
    e *= 10
    p += 1
  }
  return p
}

/** Сколько дней истории свечей тянуть под ТФ. */
function candleLookbackDays(tf: OiChartTf): number {
  switch (tf) {
    case '60':
      return 7
    case '300':
      return 14
    case '900':
      return 30
    case '3600':
      return 60
    case '14400':
      return 90
    case 'D':
      return 90
    default:
      return 30
  }
}

/** Страница ОИ: свечи выбранного тикера + гистограммы дельты OI на нижних pane. */
export function OpenInterestPage() {
  const [ticker, setTicker] = useState<OiTabTicker>('SI-12.26')
  const [tf, setTf] = useState<OiChartTf>('3600')
  const [oiRows, setOiRows] = useState<OiHistoryPoint[]>([])
  const [candles, setCandles] = useState<AlorCandleBar[]>([])
  const [loadingOi, setLoadingOi] = useState(false)
  const [loadingCandles, setLoadingCandles] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Бамп только после REST-истории свечей (не на каждый WS-тик). */
  const [candleHistoryEpoch, setCandleHistoryEpoch] = useState(0)
  /** minstep инструмента из Alor — для priceFormat свечей. */
  const [priceTick, setPriceTick] = useState<number | null>(null)
  const chartWrapRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const shouldFitRef = useRef(true)
  const oiSeriesRef = useRef<{
    fizLong: ISeriesApi<'Histogram'> | null
    fizShort: ISeriesApi<'Histogram'> | null
    yurLong: ISeriesApi<'Histogram'> | null
    yurShort: ISeriesApi<'Histogram'> | null
  }>({
    fizLong: null,
    fizShort: null,
    yurLong: null,
    yurShort: null,
  })

  useEffect(() => {
    shouldFitRef.current = true
  }, [ticker, tf])

  useEffect(() => {
    let cancelled = false
    setPriceTick(null)
    void fetchMoexSecurityMinstep(ticker).then((minstep) => {
      if (cancelled || minstep == null || !(minstep > 0)) {
        return
      }
      setPriceTick(minstep)
    })
    return () => {
      cancelled = true
    }
  }, [ticker])

  useEffect(() => {
    let cancelled = false
    let pollTimer: number | undefined

    const clearOiPanels = () => {
      setOiRows([])
      const { fizLong, fizShort, yurLong, yurShort } = oiSeriesRef.current
      fizLong?.setData([])
      fizShort?.setData([])
      yurLong?.setData([])
      yurShort?.setData([])
    }

    const token = getOiServiceToken()
    if (!token) {
      clearOiPanels()
      setError('Добавьте токен OI-сервиса в Настройках')
      return
    }

    const pollLatestOi = async () => {
      try {
        const latest = await fetchOiRecentByTicker(ticker, 2)
        if (cancelled) {
          return
        }
        setOiRows((prev) => mergeOiHistoryPoints(prev, latest))
      } catch {
        // Poll без шума в UI — история уже на графике.
      }
    }

    // Сразу сбрасываем панели прошлого тикера, пока грузится новый.
    clearOiPanels()
    setLoadingOi(true)
    setError(null)
    void fetchOiHistoryByTicker(ticker)
      .then((result) => {
        if (cancelled) {
          return
        }
        setOiRows(result)
        pollTimer = window.setInterval(() => {
          void pollLatestOi()
        }, OI_POLL_INTERVAL_MS)
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return
        }
        const message = err instanceof Error ? err.message : String(err)
        setError(message || 'Не удалось загрузить OI')
        setOiRows([])
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingOi(false)
        }
      })

    return () => {
      cancelled = true
      if (pollTimer != null) {
        window.clearInterval(pollTimer)
      }
    }
  }, [ticker])

  useEffect(() => {
    let cancelled = false
    let unsubscribe: (() => void) | undefined

    const attachLiveCandles = async (history: AlorCandleBar[]) => {
      const last = history[history.length - 1]
      const fromSec =
        last?.time ??
        Math.floor(Date.now() / 1000) - Math.max(Number(tf) || 60, 60)
      try {
        const stop = await subscribeAlorCandles({
          symbol: ticker,
          tf,
          from: fromSec,
          onBar: (bar) => {
            if (cancelled) {
              return
            }
            const series = candleSeriesRef.current
            if (series) {
              series.update({
                time: bar.time as UTCTimestamp,
                open: bar.open,
                high: bar.high,
                low: bar.low,
                close: bar.close,
              })
            }
            setCandles((prev) => upsertAlorCandleBar(prev, bar))
          },
        })
        if (cancelled) {
          stop()
          return
        }
        unsubscribe = stop
      } catch (err: unknown) {
        if (cancelled) {
          return
        }
        const message = err instanceof Error ? err.message : String(err)
        setError((prev) => prev ?? (message || 'Не удалось подписаться на свечи'))
      }
    }

    setLoadingCandles(true)
    const to = Math.floor(Date.now() / 1000)
    const from = to - candleLookbackDays(tf) * 24 * 60 * 60
    void fetchAlorCandles({ symbol: ticker, tf, from, to })
      .then(async (result) => {
        if (cancelled) {
          return
        }
        setCandles(result)
        setCandleHistoryEpoch((epoch) => epoch + 1)
        setError((prev) => {
          if (!prev) {
            return null
          }
          // Не затираем ошибку OI, только сбрасываем ошибки свечей после успеха.
          if (prev.includes('OI') || prev.includes('токен OI')) {
            return prev
          }
          return null
        })
        await attachLiveCandles(result)
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return
        }
        const message = err instanceof Error ? err.message : String(err)
        setCandles([])
        setError((prev) => prev ?? (message || 'Не удалось загрузить свечи'))
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingCandles(false)
        }
      })

    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [ticker, tf])

  useEffect(() => {
    const host = chartWrapRef.current
    if (!host || chartRef.current) {
      return
    }

    const chart = createChart(host, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: '#131317' },
        textColor: 'rgba(255,255,255,0.75)',
        attributionLogo: false,
        panes: {
          separatorColor: 'rgba(255,255,255,0.12)',
          separatorHoverColor: 'rgba(255,255,255,0.25)',
        },
      },
      grid: {
        vertLines: { color: 'rgba(255,255,255,0.06)' },
        horzLines: { color: 'rgba(255,255,255,0.06)' },
      },
      rightPriceScale: {
        borderColor: 'rgba(255,255,255,0.12)',
      },
      localization: {
        locale: 'ru-RU',
        timeFormatter: formatOiChartCrosshairTime,
      },
      timeScale: {
        borderColor: 'rgba(255,255,255,0.12)',
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) =>
          formatOiChartTickMark(time, tickMarkType),
      },
      crosshair: {
        vertLine: { color: 'rgba(255,255,255,0.2)' },
        horzLine: { color: 'rgba(255,255,255,0.2)' },
      },
    })

    const candlesSeries = chart.addSeries(
      CandlestickSeries,
      {
        upColor: '#22c55e',
        downColor: '#ef4444',
        borderUpColor: '#22c55e',
        borderDownColor: '#ef4444',
        wickUpColor: '#22c55e',
        wickDownColor: '#ef4444',
      },
      0,
    )

    // Отдельная панель под каждый OI (без суммы).
    chart.addPane()
    chart.addPane()
    chart.addPane()
    chart.addPane()
    const panes = chart.panes()
    panes[0]?.setStretchFactor(0.4)
    panes[1]?.setStretchFactor(0.15)
    panes[2]?.setStretchFactor(0.15)
    panes[3]?.setStretchFactor(0.15)
    panes[4]?.setStretchFactor(0.15)

    const fizLong = chart.addSeries(
      HistogramSeries,
      {
        color: SERIES_COLORS.fizLong,
        base: 0,
        title: 'Δ Физ Long',
        priceScaleId: 'right',
      },
      1,
    )
    const fizShort = chart.addSeries(
      HistogramSeries,
      {
        color: SERIES_COLORS.fizShort,
        base: 0,
        title: 'Δ Физ Short',
        priceScaleId: 'right',
      },
      2,
    )
    const yurLong = chart.addSeries(
      HistogramSeries,
      {
        color: SERIES_COLORS.yurLong,
        base: 0,
        title: 'Δ Юр Long',
        priceScaleId: 'right',
      },
      3,
    )
    const yurShort = chart.addSeries(
      HistogramSeries,
      {
        color: SERIES_COLORS.yurShort,
        base: 0,
        title: 'Δ Юр Short',
        priceScaleId: 'right',
      },
      4,
    )

    chartRef.current = chart
    candleSeriesRef.current = candlesSeries
    oiSeriesRef.current = { fizLong, fizShort, yurLong, yurShort }

    const resizeObserver = new ResizeObserver(() => {
      const width = host.clientWidth
      const height = host.clientHeight
      chart.applyOptions({ width, height })
    })
    resizeObserver.observe(host)

    return () => {
      resizeObserver.disconnect()
      chart.remove()
      chartRef.current = null
      candleSeriesRef.current = null
      oiSeriesRef.current = {
        fizLong: null,
        fizShort: null,
        yurLong: null,
        yurShort: null,
      }
    }
  }, [])

  useEffect(() => {
    const series = candleSeriesRef.current
    if (!series || priceTick == null || !(priceTick > 0)) {
      return
    }
    series.applyOptions({
      priceFormat: {
        type: 'price',
        precision: priceDecimalsFromMinstep(priceTick),
        minMove: priceTick,
      },
    })
  }, [priceTick, candleHistoryEpoch])

  useEffect(() => {
    const candleSeries = candleSeriesRef.current
    if (!candleSeries || candleHistoryEpoch === 0) {
      return
    }
    // Полный setData только после REST-истории. Live — series.update в WS-колбэке.
    const data: CandlestickData<UTCTimestamp>[] = candles.map((bar) => ({
      time: bar.time as UTCTimestamp,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
    }))
    candleSeries.setData(data)
    // candles читаем только в момент смены epoch (батч с setCandles).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- не на каждый WS-тик
  }, [candleHistoryEpoch])

  useEffect(() => {
    const { fizLong, fizShort, yurLong, yurShort } = oiSeriesRef.current
    if (!fizLong || !fizShort || !yurLong || !yurShort) {
      return
    }

    fizLong.setData(toOiDeltaHistogram(oiRows, (row) => row.fizLong, SERIES_COLORS.fizLong))
    fizShort.setData(toOiDeltaHistogram(oiRows, (row) => row.fizShort, SERIES_COLORS.fizShort))
    yurLong.setData(toOiDeltaHistogram(oiRows, (row) => row.yurLong, SERIES_COLORS.yurLong))
    yurShort.setData(toOiDeltaHistogram(oiRows, (row) => row.yurShort, SERIES_COLORS.yurShort))
  }, [oiRows])

  useEffect(() => {
    if (!shouldFitRef.current || loadingOi || loadingCandles) {
      return
    }
    if (oiRows.length === 0 && candles.length === 0) {
      return
    }
    chartRef.current?.timeScale().fitContent()
    shouldFitRef.current = false
  }, [loadingOi, loadingCandles, oiRows.length, candles.length, candleHistoryEpoch])

  const loading = loadingOi || loadingCandles
  const showEmpty = !loading && !error && oiRows.length === 0 && candles.length === 0

  return (
    <div className="flex h-[calc(100vh-var(--app-chrome-offset,3.5rem))] min-h-0 flex-col gap-2 px-3 pt-3 pb-0">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <Tabs value={ticker} onValueChange={(value) => setTicker(value as OiTabTicker)}>
          <UnderlineTabsList>
            {OI_TABS.map((tab) => (
              <UnderlineTabsTrigger key={tab} value={tab}>
                {tab}
              </UnderlineTabsTrigger>
            ))}
          </UnderlineTabsList>
        </Tabs>

        <div className="flex items-center gap-1 rounded-md border bg-card/60 p-0.5" role="group" aria-label="Таймфрейм">
          {TF_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={cn(
                'rounded px-2 py-1 text-[11px] font-medium transition-colors',
                tf === opt.value
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
              aria-pressed={tf === opt.value}
              onClick={() => setTf(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-md border bg-card p-3">
        {loading ? <div className="mb-2 text-sm text-muted-foreground">Загрузка…</div> : null}
        {!loading && error ? <div className="mb-2 text-sm text-destructive">{error}</div> : null}
        {showEmpty ? (
          <div className="mb-2 text-sm text-muted-foreground">Нет данных по свечам / открытому интересу</div>
        ) : null}

        <div className="flex h-full min-h-0 flex-col gap-2">
          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span className="text-foreground/80">Свечи · Δ OI (к пред. точке):</span>
            <span style={{ color: SERIES_COLORS.fizLong }}>Физ Long</span>
            <span style={{ color: SERIES_COLORS.fizShort }}>Физ Short</span>
            <span style={{ color: SERIES_COLORS.yurLong }}>Юр Long</span>
            <span style={{ color: SERIES_COLORS.yurShort }}>Юр Short</span>
            <span style={{ color: OI_DELTA_DOWN_COLOR }}>отрицательная Δ</span>
          </div>
          <div ref={chartWrapRef} className="min-h-0 flex-1" />
        </div>
      </div>
    </div>
  )
}
