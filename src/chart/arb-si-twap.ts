import { bareLegCode, parseCompositeTicker } from '@/chart/alor-spread'
import type { MoexAlgoPattern, MoexAlgoTrade } from '@/pages/ScalpingMoex/detection/moex-algo-detection'
import {
  buildMoexAlgoDetectionOptions,
  detectMoexAlgosFromPrints,
  isMoexAlgoPatternConfirmed,
  shouldKeepMoexAlgoPatternInList,
} from '@/pages/ScalpingMoex/detection/moex-algo-detection'
import { resolveTwChartThemeColors } from '@/components/tw-chart-theme'
import type { Mark } from '@/assets/charting_library'

/** Сделка SI для детекции и загрузки. */
export interface ArbSiTwapTrade {
  /** Время, ms */
  timeMs: number
  /** Объём, лоты */
  qty: number
  /** Сторона агрессора */
  side: 'buy' | 'sell'
}

/** Удар TWAP в тултипе. */
export interface ArbSiTwapHit {
  /** Время удара, ms */
  timeMs: number
  /** Объём клипа */
  volume: number
  /** Сторона */
  side: 'buy' | 'sell'
  /** Тикер ноги SI */
  symbol: string
}

/** Bar mark TWAP для TradingView getMarks. */
export type ArbSiTwapMark = Mark & {
  /** 1 = под баром (buy) */
  direction?: number
  /** Неактивная серия */
  inactive?: boolean
}

/** Смещение MSK от UTC, ms. */
const MSK_OFFSET_MS = 3 * 3600_000

/** Максимум календарных дней в одном окне загрузки. */
export const ARB_SI_TWAP_MAX_DAYS = 21

/** Фьючерс SI-*. */
const SI_FUTURE_RE = /^SI-\d{1,2}\.\d{2}$/i

/**
 * Ноги SI-* из тикера графика (спред или одиночный).
 */
export function extractArbSiTwapLegs(ticker: string): string[] {
  const raw = ticker.trim()
  if (!raw) {
    return []
  }
  const composite = raw.includes('/') ? parseCompositeTicker(raw) : null
  const codes = composite?.map((leg) => leg.code) ?? [bareLegCode(raw)]
  const out: string[] = []
  const seen = new Set<string>()
  for (const code of codes) {
    const bare = bareLegCode(code).replace(/\*.*$/, '').trim().toUpperCase()
    if (!SI_FUTURE_RE.test(bare) || seen.has(bare)) {
      continue
    }
    seen.add(bare)
    out.push(bare)
  }
  return out
}

/**
 * YYYY-MM-DD календарного дня Europe/Moscow.
 */
export function formatMoscowDay(ms: number): string {
  const msk = new Date(ms + MSK_OFFSET_MS)
  const year = msk.getUTCFullYear()
  const month = String(msk.getUTCMonth() + 1).padStart(2, '0')
  const day = String(msk.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Границы календарного дня MSK: [fromMs, toMs).
 */
export function moscowDayBoundsMs(day: string): { fromMs: number; toMs: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return null
  }
  const fromMs = Date.parse(`${day}T00:00:00+03:00`)
  if (!Number.isFinite(fromMs)) {
    return null
  }
  return { fromMs, toMs: fromMs + 86_400_000 }
}

/**
 * Календарные дни MSK, пересекающие [fromSec, toSec].
 * При переполнении оставляет самые новые {@link ARB_SI_TWAP_MAX_DAYS}.
 */
export function listMoscowDaysInRange(fromSec: number, toSec: number): string[] {
  if (!(fromSec > 0) || !(toSec > 0) || toSec < fromSec) {
    return []
  }
  const fromMs = Math.floor(fromSec) * 1000
  const toMs = Math.ceil(toSec) * 1000
  const startDay = formatMoscowDay(fromMs)
  const endDay = formatMoscowDay(Math.max(fromMs, toMs - 1))
  const startBounds = moscowDayBoundsMs(startDay)
  const endBounds = moscowDayBoundsMs(endDay)
  if (!startBounds || !endBounds) {
    return []
  }
  const days: string[] = []
  for (let t = startBounds.fromMs; t <= endBounds.fromMs; t += 86_400_000) {
    days.push(formatMoscowDay(t))
  }
  if (days.length <= ARB_SI_TWAP_MAX_DAYS) {
    return days
  }
  return days.slice(days.length - ARB_SI_TWAP_MAX_DAYS)
}

/**
 * Длительность бара TradingView, сек.
 */
export function resolutionToSeconds(resolution: string): number {
  const raw = resolution.trim().toUpperCase()
  if (raw === 'D' || raw === '1D') {
    return 86_400
  }
  if (raw === 'W' || raw === '1W') {
    return 7 * 86_400
  }
  const seconds = /^(\d+)S$/.exec(raw)
  if (seconds) {
    return Number(seconds[1])
  }
  const minutes = Number(raw)
  if (Number.isFinite(minutes) && minutes > 0) {
    return minutes * 60
  }
  return 60
}

/**
 * Привязка времени удара к открытию бара текущего ТФ.
 */
export function snapTradeTimeToResolution(timeSec: number, resolution: string): number {
  if (!(timeSec > 0)) {
    return timeSec
  }
  const raw = resolution.trim().toUpperCase()
  if (raw === 'D' || raw === '1D' || raw === 'W' || raw === '1W') {
    const barSec = resolutionToSeconds(resolution)
    return Math.floor(timeSec / barSec) * barSec
  }
  const barSec = resolutionToSeconds(resolution)
  if (!(barSec > 0)) {
    return timeSec
  }
  return Math.floor(timeSec / barSec) * barSec
}

/**
 * Детекция TWAP по принтам SI (как кластер / реплей).
 */
export function detectArbSiTwapPatterns(trades: readonly ArbSiTwapTrade[]): MoexAlgoPattern[] {
  if (!trades.length) {
    return []
  }
  const prints: MoexAlgoTrade[] = []
  let maxTime = 0
  for (const trade of trades) {
    if (!(trade.timeMs > 0) || !(trade.qty > 0)) {
      continue
    }
    prints.push({
      time: trade.timeMs,
      volume: trade.qty,
      side: trade.side === 'sell' ? 'sell' : 'buy',
    })
    if (trade.timeMs > maxTime) {
      maxTime = trade.timeMs
    }
  }
  if (!prints.length) {
    return []
  }
  const nowMs = maxTime + 1
  return detectMoexAlgosFromPrints(
    prints,
    buildMoexAlgoDetectionOptions({ algoMinVolume: 0, algoMinDurationSec: 0 }, nowMs),
  ).filter((pattern) => shouldKeepMoexAlgoPatternInList(pattern, nowMs))
}

/** Компактный объём. */
function formatMarkVolume(value: number): string {
  if (!Number.isFinite(value)) {
    return '—'
  }
  if (Math.abs(value) >= 1000) {
    return `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)}k`
  }
  return String(Math.round(value * 100) / 100)
}

/** Компактный интервал. */
function formatMarkInterval(ms: number): string {
  if (!(ms > 0)) {
    return ''
  }
  if (ms >= 10_000) {
    return `${(ms / 1000).toFixed(1)}с`
  }
  return `${(ms / 1000).toFixed(2)}с`
}

/**
 * SVG точки buy/sell.
 */
export function buildArbSiTwapDotSvg(color: string, opacity = 1): string {
  const base = color.trim() || '#24ae64'
  const clamped = Math.min(1, Math.max(0, opacity))
  const fill =
    clamped < 1
      ? base.startsWith('#') && base.length === 7
        ? `${base}${Math.round(clamped * 255)
            .toString(16)
            .padStart(2, '0')}`
        : base
      : base
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
  <circle cx="12" cy="12" r="5.5" fill="${fill}" stroke="rgba(0,0,0,${0.35 * clamped})" stroke-width="1"/>
</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/**
 * Строка тултипа TWAP как на фронте: `BUY · 10 / 2.00с · ×4`.
 */
export function formatArbSiTwapTooltipLine(hit: ArbSiTwapHit, hitsOnBar: readonly ArbSiTwapHit[]): string {
  const side = hit.side === 'sell' ? 'SELL' : 'BUY'
  const same = hitsOnBar.filter((item) => item.side === hit.side && item.symbol === hit.symbol)
  const vol = same[0]?.volume ?? hit.volume
  const count = same.length || 1
  let intervalMs = 0
  if (same.length >= 2) {
    intervalMs = same[1]!.timeMs - same[0]!.timeMs
  }
  const interval = intervalMs > 0 ? ` / ${formatMarkInterval(intervalMs)}` : ''
  const symbolPrefix = hit.symbol ? `${hit.symbol} · ` : ''
  return `${symbolPrefix}${side} · ${formatMarkVolume(vol)}${interval} · ×${count}`
}

/**
 * Паттерны SI → hits по сетке клипов.
 */
export function patternsToArbSiTwapHits(
  symbol: string,
  patterns: readonly MoexAlgoPattern[],
): ArbSiTwapHit[] {
  const hits: ArbSiTwapHit[] = []
  for (const algo of patterns) {
    if (!(algo.count > 0) || !(algo.intervalMs > 0) || !(algo.startTime > 0)) {
      continue
    }
    const side = algo.side === 'sell' ? 'sell' : 'buy'
    const count = Math.min(Math.max(1, Math.floor(algo.count)), 500)
    for (let i = 0; i < count; i += 1) {
      const timeMs = algo.startTime + i * algo.intervalMs
      if (algo.lastTime > 0 && timeMs > algo.lastTime + algo.intervalMs) {
        break
      }
      hits.push({ timeMs, volume: algo.volume, side, symbol })
    }
  }
  hits.sort((a, b) => a.timeMs - b.timeMs)
  return hits
}

/**
 * Hits → TV marks (точки). Текст TV пустой — тултип по клику.
 */
export function buildArbSiTwapMarks(
  hits: readonly ArbSiTwapHit[],
  patterns: readonly { symbol: string; pattern: MoexAlgoPattern }[],
): ArbSiTwapMark[] {
  if (!hits.length) {
    return []
  }
  const colors = resolveTwChartThemeColors()
  const groups = new Map<string, ArbSiTwapHit[]>()
  for (const hit of hits) {
    const timeSec = Math.floor(hit.timeMs / 1000)
    if (!(timeSec > 0)) {
      continue
    }
    const key = `${timeSec}|${hit.side}`
    const list = groups.get(key)
    if (list) {
      list.push(hit)
    } else {
      groups.set(key, [hit])
    }
  }

  const marks: ArbSiTwapMark[] = []
  for (const group of groups.values()) {
    const primary = group[0]!
    const timeSec = Math.floor(primary.timeMs / 1000)
    const isBuy = primary.side === 'buy'
    const confirmed = group.some((hit) => {
      const match = patterns.find(
        (item) =>
          item.symbol === hit.symbol &&
          item.pattern.side === hit.side &&
          item.pattern.volume === hit.volume &&
          hit.timeMs >= item.pattern.startTime - item.pattern.intervalMs &&
          hit.timeMs <= item.pattern.lastTime + item.pattern.intervalMs,
      )
      return match ? isMoexAlgoPatternConfirmed(match.pattern) : false
    })
    const live = group.some((hit) => {
      const match = patterns.find(
        (item) =>
          item.symbol === hit.symbol &&
          item.pattern.side === hit.side &&
          item.pattern.volume === hit.volume &&
          hit.timeMs >= item.pattern.startTime - 1 &&
          hit.timeMs <= item.pattern.lastTime + item.pattern.intervalMs,
      )
      return match ? match.pattern.active !== false : false
    })
    const sideColor = confirmed
      ? isBuy
        ? colors.success
        : colors.destructive
      : '#94a3b8'
    const lines: string[] = ['TWAP']
    const seen = new Set<string>()
    for (const hit of group) {
      const line = formatArbSiTwapTooltipLine(hit, group)
      if (!seen.has(line)) {
        seen.add(line)
        lines.push(line)
      }
    }
    marks.push({
      id: `twap-${timeSec}-${primary.side}`,
      time: timeSec,
      color: { border: 'rgba(0,0,0,0)', background: 'rgba(0,0,0,0)' },
      text: lines.join('\n'),
      label: '',
      labelFontColor: sideColor,
      minSize: 10,
      borderWidth: 0,
      hoveredBorderWidth: 2,
      direction: isBuy ? 1 : 0,
      inactive: live ? undefined : true,
      imageUrl: buildArbSiTwapDotSvg(sideColor, live ? 1 : 0.35),
      showLabelWhenImageLoaded: false,
    })
  }
  marks.sort((a, b) => a.time - b.time)
  return marks
}

/** Реестр marks по тикеру графика. */
const marksByTicker = new Map<string, ArbSiTwapMark[]>()
/** Тултипы по id mark. */
const tooltipByMarkId = new Map<string, string>()

/**
 * Нормализует тикер графика для реестра marks.
 */
export function normalizeArbSiTwapChartTicker(ticker: string): string {
  return ticker
    .split('/')
    .map((part) => bareLegCode(part).replace(/\*.*$/, '').trim().toUpperCase())
    .filter(Boolean)
    .join('/')
}

/**
 * Кладёт marks TWAP для тикера графика.
 */
export function setArbSiTwapMarks(ticker: string, marks: readonly ArbSiTwapMark[]): void {
  const key = normalizeArbSiTwapChartTicker(ticker)
  if (!key) {
    return
  }
  marksByTicker.set(key, [...marks])
}

/**
 * Сбрасывает marks тикера.
 */
export function clearArbSiTwapMarks(ticker: string): void {
  const key = normalizeArbSiTwapChartTicker(ticker)
  marksByTicker.delete(key)
}

/**
 * Тултип mark по id.
 */
export function getArbSiTwapMarkTooltip(markId: string | number): string | null {
  return tooltipByMarkId.get(String(markId)) ?? null
}

/**
 * Marks для DataFeed.getMarks: snap к ТФ и склейка на баре.
 */
export function getArbSiTwapMarksForRange(
  ticker: string,
  fromSec: number,
  toSec: number,
  resolution: string,
): Mark[] {
  const key = normalizeArbSiTwapChartTicker(ticker)
  const source = marksByTicker.get(key)
  if (!source?.length) {
    return []
  }
  const byBar = new Map<string, ArbSiTwapMark>()
  for (const mark of source) {
    const barTime = snapTradeTimeToResolution(mark.time, resolution)
    if (barTime < fromSec || barTime > toSec) {
      continue
    }
    const mapKey = `${barTime}:${mark.direction ?? 0}`
    const existing = byBar.get(mapKey)
    if (!existing) {
      const next: ArbSiTwapMark = {
        ...mark,
        id: `${mark.id}-${barTime}`,
        time: barTime,
      }
      byBar.set(mapKey, next)
      continue
    }
    const mergedText = mergeTwapTooltipText(String(existing.text ?? ''), String(mark.text ?? ''))
    const preferIncoming = Boolean(existing.inactive) && !mark.inactive
    byBar.set(mapKey, {
      ...existing,
      text: mergedText,
      inactive: Boolean(existing.inactive) && Boolean(mark.inactive) ? true : undefined,
      imageUrl: preferIncoming ? mark.imageUrl : existing.imageUrl,
      labelFontColor: preferIncoming ? mark.labelFontColor : existing.labelFontColor,
    })
  }
  const out: Mark[] = []
  for (const mark of byBar.values()) {
    const tip = String(mark.text ?? '').trim()
    if (tip) {
      tooltipByMarkId.set(String(mark.id), tip)
    }
    out.push({
      ...mark,
      text: '',
    })
  }
  out.sort((a, b) => a.time - b.time)
  return out
}

/**
 * Склеивает sectioned TWAP-тултипы без дубля шапки.
 */
function mergeTwapTooltipText(left: string, right: string): string {
  const lines: string[] = []
  const seen = new Set<string>()
  for (const raw of `${left}\n${right}`.split('\n')) {
    const trimmed = raw.trim()
    if (!trimmed || trimmed === 'TWAP' || seen.has(trimmed)) {
      continue
    }
    seen.add(trimmed)
    lines.push(trimmed)
  }
  return lines.length ? ['TWAP', ...lines].join('\n') : ''
}
