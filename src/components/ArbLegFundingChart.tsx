import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ColorType,
  createChart,
  CrosshairMode,
  LineSeries,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts'
import {
  aggregateLegFundingPoints,
  fetchLegFundingHistory,
  LEG_FUNDING_CHART_TFS,
  legFundingLookbackMs,
  resolveLegFundingHistorySpec,
  type LegFundingChartTf,
  type LegFundingPoint,
} from '@/arbitrages/leg-funding-history'
import { cn } from '@/lib/utils'

interface ArbLegFundingChartProps {
  /** Chart-тикер ноги */
  code: string
  /** Доп. класс */
  className?: string
}

/**
 * Мини-график истории фандинга одной ноги с выбором ТФ.
 */
export function ArbLegFundingChart({ code, className }: ArbLegFundingChartProps) {
  const spec = useMemo(() => resolveLegFundingHistorySpec(code), [code])
  const [tf, setTf] = useState<LegFundingChartTf>('1D')
  const [points, setPoints] = useState<LegFundingPoint[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Line'> | null>(null)

  const seriesPoints = useMemo(() => aggregateLegFundingPoints(points, tf), [points, tf])

  useEffect(() => {
    if (!spec) {
      setPoints([])
      setError(null)
      setLoading(false)
      return
    }
    let cancelled = false
    const toMs = Date.now()
    const fromMs = toMs - legFundingLookbackMs(tf)
    setLoading(true)
    setError(null)
    void fetchLegFundingHistory(spec.code, fromMs, toMs)
      .then((next) => {
        if (cancelled) {
          return
        }
        setPoints(next)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return
        }
        console.warn('История фандинга:', spec.code, err)
        setError(err instanceof Error ? err.message : String(err))
        setPoints([])
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [spec, tf])

  useEffect(() => {
    const container = containerRef.current
    if (!container || !spec) {
      return
    }
    const chart = createChart(container, {
      width: container.clientWidth,
      height: 140,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: 'rgba(166, 189, 213, 0.85)',
        fontSize: 10,
      },
      grid: {
        vertLines: { color: 'rgba(166, 189, 213, 0.08)' },
        horzLines: { color: 'rgba(166, 189, 213, 0.08)' },
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.12, bottom: 0.12 },
      },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
      },
      handleScroll: false,
      handleScale: false,
    })
    chartRef.current = chart
    const line = chart.addSeries(LineSeries, {
      color: 'rgb(41, 98, 255)',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: true,
      priceFormat: {
        type: 'custom',
        formatter: (price: number) =>
          spec.unit === 'percent'
            ? `${price.toLocaleString('ru-RU', { maximumFractionDigits: 4 })}%`
            : `${price.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ₽`,
        minMove: 0.0001,
      },
    })
    seriesRef.current = line
    line.createPriceLine({
      price: 0,
      color: 'rgba(166, 189, 213, 0.45)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: false,
    })

    const resizeObserver = new ResizeObserver(() => {
      if (!containerRef.current || !chartRef.current) {
        return
      }
      chartRef.current.applyOptions({ width: containerRef.current.clientWidth })
    })
    resizeObserver.observe(container)

    return () => {
      resizeObserver.disconnect()
      chart.remove()
      chartRef.current = null
      seriesRef.current = null
    }
  }, [spec])

  useEffect(() => {
    const series = seriesRef.current
    const chart = chartRef.current
    if (!series || !chart) {
      return
    }
    const data = seriesPoints.map((point) => ({
      time: Math.floor(point.timeMs / 1000) as UTCTimestamp,
      value: point.value,
    }))
    series.setData(data)
    if (data.length > 0) {
      chart.timeScale().fitContent()
    }
  }, [seriesPoints])

  if (!spec) {
    return null
  }

  const last = seriesPoints.length > 0 ? seriesPoints[seriesPoints.length - 1]!.value : null
  const unitLabel = spec.unit === 'percent' ? '%' : '₽/лот'

  return (
    <div className={cn('space-y-1.5 rounded-none border border-border/60 px-2 py-2', className)}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1 truncate text-[11px] font-medium text-foreground" title={code}>
          {code}
          <span className="ml-1 font-normal text-muted-foreground">· {unitLabel}</span>
          {last != null ? (
            <span className="ml-1 tabular-nums text-muted-foreground">
              {spec.unit === 'percent'
                ? `${last.toLocaleString('ru-RU', { maximumFractionDigits: 4 })}%`
                : `${last.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ₽`}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {LEG_FUNDING_CHART_TFS.map((item) => {
            const active = item === tf
            return (
              <button
                key={item}
                type="button"
                className={cn(
                  'h-6 min-w-8 rounded-sm px-1.5 text-[10px] font-medium transition-colors',
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
                aria-pressed={active}
                onClick={() => setTf(item)}
              >
                {item}
              </button>
            )
          })}
        </div>
      </div>
      <div className="relative h-[140px] w-full">
        <div ref={containerRef} className="absolute inset-0" />
        {loading ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] text-muted-foreground">
            Загрузка…
          </div>
        ) : null}
        {!loading && error ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-2 text-center text-[11px] text-destructive">
            {error}
          </div>
        ) : null}
        {!loading && !error && seriesPoints.length === 0 ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] text-muted-foreground">
            Нет истории
          </div>
        ) : null}
      </div>
    </div>
  )
}
