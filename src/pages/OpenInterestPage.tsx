import { useEffect, useRef, useState } from 'react'
import {
  ColorType,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type LineData,
  type UTCTimestamp,
} from 'lightweight-charts'
import { fetchOiHistoryByTicker, getOiServiceToken, type OiHistoryPoint } from '@/api/oi-service'
import { Tabs } from '@/components/ui/tabs'
import { UnderlineTabsList, UnderlineTabsTrigger } from '@/components/ui/underline-tabs'

const OI_TABS = ['SI-12.26', 'CNY-12.26', 'CNYRUBF', 'USDRUBF', 'EU-12.26', 'EURRUBF'] as const
type OiTabTicker = (typeof OI_TABS)[number]

const SERIES_COLORS = {
  fizLong: '#22c55e',
  fizShort: '#16a34a',
  yurLong: '#3b82f6',
  yurShort: '#1d4ed8',
  total: '#f59e0b',
} as const

/** Страница ОИ с прямой загрузкой FUTOI с MOEX AlgoPack. */
export function OpenInterestPage() {
  const [ticker, setTicker] = useState<OiTabTicker>('SI-12.26')
  const [rows, setRows] = useState<OiHistoryPoint[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const chartWrapRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<{
    fizLong: ISeriesApi<'Line'> | null
    fizShort: ISeriesApi<'Line'> | null
    yurLong: ISeriesApi<'Line'> | null
    yurShort: ISeriesApi<'Line'> | null
    total: ISeriesApi<'Line'> | null
  }>({
    fizLong: null,
    fizShort: null,
    yurLong: null,
    yurShort: null,
    total: null,
  })

  useEffect(() => {
    let cancelled = false
    const token = getOiServiceToken()
    if (!token) {
      setRows([])
      setError('Добавьте токен OI-сервиса в Настройках')
      return
    }
    setLoading(true)
    setError(null)
    void fetchOiHistoryByTicker(ticker)
      .then((result) => {
        if (cancelled) {
          return
        }
        setRows(result)
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return
        }
        const message = err instanceof Error ? err.message : String(err)
        setError(message || 'Не удалось загрузить OI')
        setRows([])
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [ticker])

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
      },
      grid: {
        vertLines: { color: 'rgba(255,255,255,0.06)' },
        horzLines: { color: 'rgba(255,255,255,0.06)' },
      },
      rightPriceScale: {
        borderColor: 'rgba(255,255,255,0.12)',
      },
      timeScale: {
        borderColor: 'rgba(255,255,255,0.12)',
        timeVisible: true,
        secondsVisible: false,
      },
      crosshair: {
        vertLine: { color: 'rgba(255,255,255,0.2)' },
        horzLine: { color: 'rgba(255,255,255,0.2)' },
      },
    })

    const fizLong = chart.addSeries(LineSeries, {
      color: SERIES_COLORS.fizLong,
      lineWidth: 2,
      title: 'Физ Long',
    })
    const fizShort = chart.addSeries(LineSeries, {
      color: SERIES_COLORS.fizShort,
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      title: 'Физ Short',
    })
    const yurLong = chart.addSeries(LineSeries, {
      color: SERIES_COLORS.yurLong,
      lineWidth: 2,
      title: 'Юр Long',
    })
    const yurShort = chart.addSeries(LineSeries, {
      color: SERIES_COLORS.yurShort,
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      title: 'Юр Short',
    })
    const total = chart.addSeries(LineSeries, {
      color: SERIES_COLORS.total,
      lineWidth: 2,
      title: 'Сумма',
    })

    chartRef.current = chart
    seriesRef.current = { fizLong, fizShort, yurLong, yurShort, total }

    const resizeObserver = new ResizeObserver(() => {
      const width = host.clientWidth
      const height = host.clientHeight
      chart.applyOptions({ width, height })
      chart.timeScale().fitContent()
    })
    resizeObserver.observe(host)

    return () => {
      resizeObserver.disconnect()
      chart.remove()
      chartRef.current = null
      seriesRef.current = { fizLong: null, fizShort: null, yurLong: null, yurShort: null, total: null }
    }
  })

  useEffect(() => {
    const { fizLong, fizShort, yurLong, yurShort, total } = seriesRef.current
    if (!fizLong || !fizShort || !yurLong || !yurShort || !total) {
      return
    }
    const make = (pick: (row: OiHistoryPoint) => number): LineData<UTCTimestamp>[] =>
      rows.map((row) => ({ time: row.time as UTCTimestamp, value: pick(row) }))

    fizLong.setData(make((row) => row.fizLong))
    fizShort.setData(make((row) => row.fizShort))
    yurLong.setData(make((row) => row.yurLong))
    yurShort.setData(make((row) => row.yurShort))
    total.setData(make((row) => row.value))
    chartRef.current?.timeScale().fitContent()
  }, [rows])

  return (
    <div className="flex h-[calc(100vh-var(--app-chrome-offset,3.5rem))] min-h-0 flex-col gap-2 px-3 pt-3 pb-0">
      <Tabs value={ticker} onValueChange={(value) => setTicker(value as OiTabTicker)} className="shrink-0">
        <UnderlineTabsList>
          {OI_TABS.map((tab) => (
            <UnderlineTabsTrigger key={tab} value={tab}>
              {tab}
            </UnderlineTabsTrigger>
          ))}
        </UnderlineTabsList>
      </Tabs>

      <div className="min-h-0 flex-1 overflow-hidden rounded-md border bg-card p-3">
        {loading ? <div className="text-sm text-muted-foreground">Загрузка OI…</div> : null}
        {!loading && error ? <div className="text-sm text-destructive">{error}</div> : null}
        {!loading && !error && rows.length === 0 ? (
          <div className="text-sm text-muted-foreground">Нет данных по открытому интересу</div>
        ) : null}

        {!error ? (
          <div className="flex h-full min-h-0 flex-col gap-2">
            <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span style={{ color: SERIES_COLORS.fizLong }}>Физ Long</span>
              <span style={{ color: SERIES_COLORS.fizShort }}>Физ Short</span>
              <span style={{ color: SERIES_COLORS.yurLong }}>Юр Long</span>
              <span style={{ color: SERIES_COLORS.yurShort }}>Юр Short</span>
              <span style={{ color: SERIES_COLORS.total }}>Сумма</span>
            </div>
            <div ref={chartWrapRef} className="min-h-0 flex-1" />
          </div>
        ) : null}
      </div>
    </div>
  )
}
