import { useEffect, useMemo, useRef, useState } from 'react'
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
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts'
import {
  fetchAlorCandles,
  mergeAlorCandleBars,
  subscribeAlorCandles,
  upsertAlorCandleBar,
  type AlorCandleBar,
} from '@/api/alor-candles'
import {
  aggregateOiHistoryForChartTf,
  fetchOiHistoryBeforeByTicker,
  fetchOiHistoryByTicker,
  fetchOiRecentByTicker,
  getOiServiceToken,
  mergeOiHistoryPoints,
  shouldAggregateOiForChartTf,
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

/** Порог barsBefore: ниже — тянем ещё историю влево. */
const HISTORY_LOAD_BARS_BEFORE = 40

/** Сколько дней OI догружать за один скролл влево. */
const OI_HISTORY_CHUNK_DAYS = 30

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

/** Лейблы индикаторов OI на панелях. */
const OI_PANE_LEGENDS = [
  { key: 'fizLong' as const, label: 'ОИ Δ Физ Long', color: SERIES_COLORS.fizLong },
  { key: 'fizShort' as const, label: 'ОИ Δ Физ Short', color: SERIES_COLORS.fizShort },
  { key: 'yurLong' as const, label: 'ОИ Δ Юр Long', color: SERIES_COLORS.yurLong },
  { key: 'yurShort' as const, label: 'ОИ Δ Юр Short', color: SERIES_COLORS.yurShort },
]

/** Формат дельты ОИ в легенде. */
function formatOiLegendValue(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) {
    return '—'
  }
  return value.toLocaleString('ru-RU', { maximumFractionDigits: 0, signDisplay: 'exceptZero' })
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
  /** Идёт догрузка истории при скролле влево. */
  const loadingOlderRef = useRef(false)
  /** Больше нет более старых свечей у Alor. */
  const noMoreCandlesRef = useRef(false)
  /** Больше нет более старых точек OI. */
  const noMoreOiRef = useRef(false)
  const candlesRef = useRef<AlorCandleBar[]>([])
  const oiRowsRef = useRef<OiHistoryPoint[]>([])
  const tickerRef = useRef(ticker)
  const tfRef = useRef(tf)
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
  /** Value-элементы легенд OI-панелей (overlay поверх графика). */
  const paneLegendValueRefs = useRef<Record<(typeof OI_PANE_LEGENDS)[number]['key'], HTMLSpanElement | null>>({
    fizLong: null,
    fizShort: null,
    yurLong: null,
    yurShort: null,
  })
  /** Обновление лейблов pane (кроссхейр / после setData). */
  const updatePaneLegendsRef = useRef<(param?: MouseEventParams<Time>) => void>(() => undefined)

  candlesRef.current = candles
  oiRowsRef.current = oiRows
  tickerRef.current = ticker
  tfRef.current = tf

  /** На ТФ > 1ч FUTOI (5м) агрегируем под времена свечей. */
  const chartOiRows = useMemo(
    () =>
      aggregateOiHistoryForChartTf(
        oiRows,
        tf,
        candles.map((bar) => bar.time),
      ),
    [oiRows, tf, candles],
  )

  useEffect(() => {
    shouldFitRef.current = true
    noMoreCandlesRef.current = false
    noMoreOiRef.current = false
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
              updatePaneLegendsRef.current()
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
        priceScaleId: 'right',
      },
      1,
    )
    const fizShort = chart.addSeries(
      HistogramSeries,
      {
        color: SERIES_COLORS.fizShort,
        base: 0,
        priceScaleId: 'right',
      },
      2,
    )
    const yurLong = chart.addSeries(
      HistogramSeries,
      {
        color: SERIES_COLORS.yurLong,
        base: 0,
        priceScaleId: 'right',
      },
      3,
    )
    const yurShort = chart.addSeries(
      HistogramSeries,
      {
        color: SERIES_COLORS.yurShort,
        base: 0,
        priceScaleId: 'right',
      },
      4,
    )

    const updatePaneLegends = (param?: MouseEventParams<Time>) => {
      const oiSeries = {
        fizLong,
        fizShort,
        yurLong,
        yurShort,
      }
      for (const item of OI_PANE_LEGENDS) {
        const valueEl = paneLegendValueRefs.current[item.key]
        const series = oiSeries[item.key]
        if (!valueEl) {
          continue
        }
        const fromCrosshair = param?.seriesData.get(series)
        let value: number | null = null
        let barColor: string | null = null
        if (fromCrosshair && 'value' in fromCrosshair) {
          value = Number(fromCrosshair.value)
          if ('color' in fromCrosshair && typeof fromCrosshair.color === 'string') {
            barColor = fromCrosshair.color
          }
        } else {
          const last = series.lastValueData(true)
          if (!last.noData) {
            value = last.price
            barColor = last.color
          }
        }
        valueEl.textContent = formatOiLegendValue(value)
        valueEl.style.color =
          value == null || !Number.isFinite(value)
            ? 'rgba(255,255,255,0.55)'
            : (barColor ?? (value >= 0 ? item.color : OI_DELTA_DOWN_COLOR))
      }
    }

    updatePaneLegendsRef.current = updatePaneLegends
    chart.subscribeCrosshairMove((param) => {
      updatePaneLegends(param)
    })
    updatePaneLegends()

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
      updatePaneLegendsRef.current = () => undefined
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
    updatePaneLegendsRef.current()
    // candles читаем только в момент смены epoch (батч с setCandles).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- не на каждый WS-тик
  }, [candleHistoryEpoch])

  useEffect(() => {
    const { fizLong, fizShort, yurLong, yurShort } = oiSeriesRef.current
    if (!fizLong || !fizShort || !yurLong || !yurShort) {
      return
    }

    fizLong.setData(toOiDeltaHistogram(chartOiRows, (row) => row.fizLong, SERIES_COLORS.fizLong))
    fizShort.setData(toOiDeltaHistogram(chartOiRows, (row) => row.fizShort, SERIES_COLORS.fizShort))
    yurLong.setData(toOiDeltaHistogram(chartOiRows, (row) => row.yurLong, SERIES_COLORS.yurLong))
    yurShort.setData(toOiDeltaHistogram(chartOiRows, (row) => row.yurShort, SERIES_COLORS.yurShort))
    updatePaneLegendsRef.current()
  }, [chartOiRows])

  useEffect(() => {
    if (!shouldFitRef.current || loadingOi || loadingCandles) {
      return
    }
    if (chartOiRows.length === 0 && candles.length === 0) {
      return
    }
    chartRef.current?.timeScale().fitContent()
    shouldFitRef.current = false
  }, [loadingOi, loadingCandles, chartOiRows.length, candles.length, candleHistoryEpoch])

  /**
   * Догрузка свечей и OI при панорамировании влево (мало баров слева от видимого окна).
   */
  useEffect(() => {
    const chart = chartRef.current
    const candleSeries = candleSeriesRef.current
    if (!chart || !candleSeries || candleHistoryEpoch === 0) {
      return
    }

    const applyOiSeriesData = (
      rows: readonly OiHistoryPoint[],
      candleBars: readonly AlorCandleBar[],
    ) => {
      const display = aggregateOiHistoryForChartTf(
        rows,
        tfRef.current,
        candleBars.map((bar) => bar.time),
      )
      const { fizLong, fizShort, yurLong, yurShort } = oiSeriesRef.current
      fizLong?.setData(toOiDeltaHistogram(display, (row) => row.fizLong, SERIES_COLORS.fizLong))
      fizShort?.setData(toOiDeltaHistogram(display, (row) => row.fizShort, SERIES_COLORS.fizShort))
      yurLong?.setData(toOiDeltaHistogram(display, (row) => row.yurLong, SERIES_COLORS.yurLong))
      yurShort?.setData(toOiDeltaHistogram(display, (row) => row.yurShort, SERIES_COLORS.yurShort))
      updatePaneLegendsRef.current()
    }

    const shouldLoadOlderHistory = (): boolean => {
      if (loadingOlderRef.current || shouldFitRef.current) {
        return false
      }
      if (noMoreCandlesRef.current && noMoreOiRef.current) {
        return false
      }
      const logicalRange = chart.timeScale().getVisibleLogicalRange()
      if (logicalRange == null) {
        return false
      }
      const candleBars = candleSeries.barsInLogicalRange(logicalRange)
      const oiProbe = oiSeriesRef.current.fizLong
      const oiBars = oiProbe?.barsInLogicalRange(logicalRange) ?? null
      const needCandles =
        !noMoreCandlesRef.current &&
        candleBars != null &&
        candleBars.barsBefore < HISTORY_LOAD_BARS_BEFORE
      const needOi =
        !noMoreOiRef.current &&
        oiBars != null &&
        oiBars.barsBefore < HISTORY_LOAD_BARS_BEFORE
      return needCandles || needOi
    }

    const loadOlderHistory = async () => {
      if (!shouldLoadOlderHistory()) {
        return
      }

      const logicalRange = chart.timeScale().getVisibleLogicalRange()
      if (logicalRange == null) {
        return
      }

      const currentTicker = tickerRef.current
      const currentTf = tfRef.current
      const prevCandles = candlesRef.current
      const prevOi = oiRowsRef.current
      const earliestCandle = prevCandles[0]?.time
      const earliestOi = prevOi[0]?.time
      const chunkDays = candleLookbackDays(currentTf)

      loadingOlderRef.current = true
      let madeProgress = false
      try {
        let nextCandles = prevCandles
        let nextOi = prevOi
        let barsAdded = 0

        if (!noMoreCandlesRef.current && earliestCandle != null) {
          const to = earliestCandle
          const from = to - chunkDays * 24 * 60 * 60
          const older = await fetchAlorCandles({
            symbol: currentTicker,
            tf: currentTf,
            from,
            to,
          })
          if (
            currentTicker !== tickerRef.current ||
            currentTf !== tfRef.current
          ) {
            return
          }
          const beforeLen = prevCandles.length
          nextCandles = mergeAlorCandleBars(prevCandles, older)
          barsAdded = nextCandles.length - beforeLen
          if (barsAdded <= 0) {
            noMoreCandlesRef.current = true
          }
        } else if (earliestCandle == null) {
          noMoreCandlesRef.current = true
        }

        if (!noMoreOiRef.current && getOiServiceToken() && earliestOi != null) {
          const olderOi = await fetchOiHistoryBeforeByTicker(
            currentTicker,
            earliestOi,
            Math.max(chunkDays, OI_HISTORY_CHUNK_DAYS),
          )
          if (
            currentTicker !== tickerRef.current ||
            currentTf !== tfRef.current
          ) {
            return
          }
          const mergedOi = mergeOiHistoryPoints(prevOi, olderOi)
          if (mergedOi.length <= prevOi.length) {
            noMoreOiRef.current = true
          } else {
            nextOi = mergedOi
          }
        } else if (earliestOi == null || !getOiServiceToken()) {
          noMoreOiRef.current = true
        }

        if (barsAdded <= 0 && nextOi === prevOi) {
          return
        }

        if (barsAdded > 0) {
          candleSeries.setData(
            nextCandles.map((bar) => ({
              time: bar.time as UTCTimestamp,
              open: bar.open,
              high: bar.high,
              low: bar.low,
              close: bar.close,
            })),
          )
          chart.timeScale().setVisibleLogicalRange({
            from: logicalRange.from + barsAdded,
            to: logicalRange.to + barsAdded,
          })
          setCandles(nextCandles)
          madeProgress = true
        }

        if (nextOi !== prevOi || (barsAdded > 0 && shouldAggregateOiForChartTf(currentTf))) {
          applyOiSeriesData(nextOi, nextCandles)
          if (nextOi !== prevOi) {
            setOiRows(nextOi)
          }
          madeProgress = true
        }
      } catch {
        // Тихо: повтор при следующем сдвиге видимого диапазона.
      } finally {
        loadingOlderRef.current = false
        // Событие range во время загрузки могло пропуститься — ещё чанк только после успеха.
        if (madeProgress && shouldLoadOlderHistory()) {
          void loadOlderHistory()
        }
      }
    }

    const onVisibleLogicalRangeChange = () => {
      void loadOlderHistory()
    }

    chart.timeScale().subscribeVisibleLogicalRangeChange(onVisibleLogicalRangeChange)
    return () => {
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onVisibleLogicalRangeChange)
    }
  }, [candleHistoryEpoch])

  const loading = loadingOi || loadingCandles
  const showEmpty = !loading && !error && oiRows.length === 0 && candles.length === 0

  return (
    <div className="flex h-[calc(100vh-var(--app-chrome-offset,3.5rem))] min-h-0 flex-col gap-2 pt-3 pb-0">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-3">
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

      <div className="min-h-0 flex-1 overflow-hidden">
        {loading ? <div className="mb-2 px-3 text-sm text-muted-foreground">Загрузка…</div> : null}
        {!loading && error ? <div className="mb-2 px-3 text-sm text-destructive">{error}</div> : null}
        {showEmpty ? (
          <div className="mb-2 px-3 text-sm text-muted-foreground">Нет данных по свечам / открытому интересу</div>
        ) : null}

        <div className="relative h-full min-h-0">
          <div ref={chartWrapRef} className="absolute inset-0" />
          {/* Overlay: stretch как у pane (0.4 + 4×0.15), лейблы только на OI. */}
          <div className="pointer-events-none absolute inset-0 z-[1] flex flex-col">
            <div className="min-h-0" style={{ flex: '0.4 1 0%' }} />
            {OI_PANE_LEGENDS.map((item) => (
              <div
                key={item.key}
                className="relative min-h-0"
                style={{ flex: '0.15 1 0%' }}
              >
                <div className="absolute left-2 top-1 flex items-baseline gap-1.5 text-[11px] leading-none">
                  <span className="font-medium text-muted-foreground">{item.label}</span>
                  <span
                    ref={(el) => {
                      paneLegendValueRefs.current[item.key] = el
                    }}
                    className="font-semibold tabular-nums text-white/55"
                  >
                    —
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
