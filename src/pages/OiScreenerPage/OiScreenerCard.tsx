import { useEffect, useMemo, useRef } from 'react'
import {
  ColorType,
  createChart,
  CrosshairMode,
  LineSeries,
  TickMarkType,
  type IChartApi,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts'
import type { OiHistoryPoint } from '@/api/oi-service'
import { cn } from '@/lib/utils'
import {
  oiScreenerIconSrc,
  oiScreenerParticipantLabel,
  oiScreenerSideLabel,
  type OiScreenerPeriodDays,
  type OiScreenerSlot,
} from '@/pages/OiScreenerPage/oi-screener-config'
import {
  buildOiScreenerLine,
  calcOiScreenerDelta5m,
  calcOiScreenerMinMax,
} from '@/pages/OiScreenerPage/oi-screener-series'

interface OiScreenerCardProps {
  /** Слот */
  slot: OiScreenerSlot
  /** История актива */
  history: readonly OiHistoryPoint[]
  /** Период */
  periodDays: OiScreenerPeriodDays
  /** Идёт загрузка */
  loading?: boolean
}

function formatOi(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) {
    return '—'
  }
  return Math.round(value).toLocaleString('ru-RU')
}

function formatDelta(value: number | null): string {
  if (value == null || !Number.isFinite(value)) {
    return '—'
  }
  const rounded = Math.round(value)
  const sign = rounded > 0 ? '+' : ''
  return `${sign}${rounded.toLocaleString('ru-RU')}`
}

function oiChartUnixSec(time: Time): number | null {
  if (typeof time === 'number' && Number.isFinite(time)) {
    return time
  }
  if (time && typeof time === 'object' && 'year' in time) {
    const utc = Date.UTC(time.year, time.month - 1, time.day) / 1000
    return Number.isFinite(utc) ? utc : null
  }
  return null
}

/** Подписи оси времени в локальной TZ браузера. */
function formatOiChartTickMark(time: Time, tickMarkType: TickMarkType): string {
  const sec = oiChartUnixSec(time)
  if (sec == null) {
    return ''
  }
  const date = new Date(sec * 1000)
  if (tickMarkType === TickMarkType.Year) {
    return new Intl.DateTimeFormat('ru-RU', {
      year: 'numeric',
    }).format(date)
  }
  if (tickMarkType === TickMarkType.Month || tickMarkType === TickMarkType.DayOfMonth) {
    return new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit',
      month: '2-digit',
    }).format(date)
  }
  return new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

/**
 * Карточка скринера ОИ: значение, Δ5м, линия, мин/макс.
 */
export function OiScreenerCard({ slot, history, periodDays, loading }: OiScreenerCardProps) {
  const isBuy = slot.side === 'buy'
  const lineColor = isBuy ? 'rgb(34, 171, 148)' : 'rgb(242, 54, 69)'
  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Line'> | null>(null)

  const line = useMemo(
    () => buildOiScreenerLine(history, slot.participant, slot.side, periodDays),
    [history, periodDays, slot.participant, slot.side],
  )
  const last = line.length > 0 ? line[line.length - 1]!.value : null
  const delta = useMemo(() => calcOiScreenerDelta5m(line), [line])
  const mm1 = useMemo(() => calcOiScreenerMinMax(line, 1), [line])
  const mm2 = useMemo(() => calcOiScreenerMinMax(line, 2), [line])
  const mm3 = useMemo(() => calcOiScreenerMinMax(line, 3), [line])

  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }
    const chart = createChart(container, {
      width: container.clientWidth,
      height: Math.max(container.clientHeight, 132),
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: 'rgba(166, 189, 213, 0.75)',
        fontSize: 10,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: 'rgba(166, 189, 213, 0.06)' },
        horzLines: { color: 'rgba(166, 189, 213, 0.06)' },
      },
      crosshair: { mode: CrosshairMode.Magnet },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.08, bottom: 0.08 },
        entireTextOnly: true,
      },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: formatOiChartTickMark,
      },
      localization: {
        locale: 'ru-RU',
        timeFormatter: (time: UTCTimestamp) => {
          const date = new Date(time * 1000)
          return new Intl.DateTimeFormat('ru-RU', {
            day: '2-digit',
            month: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
          }).format(date)
        },
      },
      handleScroll: false,
      handleScale: false,
    })
    chartRef.current = chart
    const series = chart.addSeries(LineSeries, {
      color: lineColor,
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      priceFormat: {
        type: 'custom',
        minMove: 1,
        formatter: (price: number) =>
          Math.round(price).toLocaleString('ru-RU', { maximumFractionDigits: 0 }),
      },
    })
    seriesRef.current = series

    const resizeObserver = new ResizeObserver(() => {
      if (!containerRef.current || !chartRef.current) {
        return
      }
      chartRef.current.applyOptions({
        width: containerRef.current.clientWidth,
        height: Math.max(containerRef.current.clientHeight, 132),
      })
    })
    resizeObserver.observe(container)

    return () => {
      resizeObserver.disconnect()
      chart.remove()
      chartRef.current = null
      seriesRef.current = null
    }
  }, [lineColor])

  useEffect(() => {
    const series = seriesRef.current
    const chart = chartRef.current
    if (!series || !chart) {
      return
    }
    series.applyOptions({ color: lineColor })
    series.setData(
      line.map((point) => ({
        time: point.time as UTCTimestamp,
        value: Math.round(point.value),
      })),
    )
    if (line.length > 0) {
      chart.timeScale().fitContent()
    }
  }, [line, lineColor])

  const deltaClass =
    delta == null || delta === 0
      ? 'text-muted-foreground'
      : delta > 0
        ? 'text-[#22ab94]'
        : 'text-[#f23645]'

  return (
    <div className="flex min-h-0 flex-col overflow-hidden rounded-none bg-card">
      <div className="flex shrink-0 items-center gap-2 px-2.5 py-1.5">
        <img
          src={oiScreenerIconSrc(slot.iconKey)}
          alt=""
          width={20}
          height={20}
          className="size-5 shrink-0 rounded-full object-cover"
          loading="lazy"
          decoding="async"
        />
        <span className="truncate text-sm font-semibold text-foreground">{slot.label}</span>
        <div className="flex items-center gap-0.5 rounded-none bg-muted/40 p-0.5 text-[10px]">
          <span
            className={cn(
              'rounded-none px-1.5 py-0.5',
              slot.participant === 'yur'
                ? 'bg-background text-foreground'
                : 'text-muted-foreground',
            )}
          >
            Юр
          </span>
          <span
            className={cn(
              'rounded-none px-1.5 py-0.5',
              slot.participant === 'fiz'
                ? 'bg-background text-foreground'
                : 'text-muted-foreground',
            )}
          >
            Физ
          </span>
        </div>
        <span
          className={cn(
            'rounded-none px-1.5 py-0.5 text-[10px] font-semibold',
            isBuy ? 'bg-[#22ab94]/15 text-[#22ab94]' : 'bg-[#f23645]/15 text-[#f23645]',
          )}
        >
          {oiScreenerSideLabel(slot.side)}
        </span>
        <span className="ml-auto truncate text-[10px] text-muted-foreground">
          ОИ {oiScreenerParticipantLabel(slot.participant)} · 5м · {periodDays}{' '}
          {periodDays === 1 ? 'день' : periodDays === 2 ? 'дня' : 'дня'}
        </span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-1 px-2.5 pt-2 pb-2">
        <div className="shrink-0">
          <div className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
            {loading && last == null ? '…' : formatOi(last)}
          </div>
          <div className={cn('text-xs tabular-nums', deltaClass)}>
            {loading && delta == null ? '…' : formatDelta(delta)} за 5 мин
          </div>
        </div>

        <div className="relative min-h-[132px] flex-1">
          <div ref={containerRef} className="absolute inset-0" />
          {!loading && line.length === 0 ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] text-muted-foreground">
              Нет данных
            </div>
          ) : null}
        </div>

        <table className="w-full shrink-0 border-collapse text-[10px]">
          <thead>
            <tr className="text-muted-foreground">
              <th className="py-0.5 text-left font-medium" />
              <th className="py-0.5 text-right font-medium">1 день</th>
              <th className="py-0.5 text-right font-medium">2 дня</th>
              <th className="py-0.5 text-right font-medium">3 дня</th>
            </tr>
          </thead>
          <tbody className="tabular-nums text-foreground">
            <tr>
              <td className="py-0.5 text-muted-foreground">Мин</td>
              <td className="py-0.5 text-right">{formatOi(mm1.min)}</td>
              <td className="py-0.5 text-right">{formatOi(mm2.min)}</td>
              <td className="py-0.5 text-right">{formatOi(mm3.min)}</td>
            </tr>
            <tr>
              <td className="py-0.5 text-muted-foreground">Макс</td>
              <td className="py-0.5 text-right">{formatOi(mm1.max)}</td>
              <td className="py-0.5 text-right">{formatOi(mm2.max)}</td>
              <td className="py-0.5 text-right">{formatOi(mm3.max)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}
