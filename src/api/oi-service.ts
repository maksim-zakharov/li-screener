import { invoke } from '@tauri-apps/api/core'

/** Точка OI-истории в формате фронта. */
export interface OiHistoryPoint {
  /** Unix-время в секундах. */
  time: number
  /** Лонг физлиц. */
  fizLong: number
  /** Шорт физлиц. */
  fizShort: number
  /** Лонг юрлиц. */
  yurLong: number
  /** Шорт юрлиц. */
  yurShort: number
  /** Суммарный OI (fizLong + yurLong). */
  value: number
}

interface FutoiRow {
  ticker?: string
  tradedate?: string
  tradetime?: string
  clgroup?: string
  iz_long?: unknown
  iz_short?: unknown
  fl_long?: unknown
  fl_short?: unknown
  pos_long?: unknown
  pos_short?: unknown
}

interface ParsedFuturesSymbol {
  sectype: string
  moexSecid: string
}

const OI_SERVICE_TOKEN_STORAGE_KEY = 'oiServiceToken'
/** Прямой host AlgoPack; в браузерном Vite DEV — локальный proxy `/oi-api`. */
const OI_SERVICE_DIRECT_BASE_URL = 'https://apim.moex.com/iss'
const OI_SERVICE_DEV_PROXY_BASE_URL = '/oi-api/iss'
const OI_HISTORY_LOOKBACK_DAYS = 90
const OI_MAX_PAGES = 25
const OI_PAGE_LIMIT = 1000

/**
 * Tauri-сборка ставит VITE_TAURI=1 (надёжнее, чем runtime `__TAURI_INTERNALS__`:
 * в tauri:dev страница с Vite-origin и детект часто ложный → брал proxy).
 */
function useTauriOiProxy(): boolean {
  if (import.meta.env.VITE_TAURI === '1') {
    return true
  }
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

/** База FUTOI: relative proxy только в чистом Vite DEV (не Tauri). */
function getOiServiceBaseUrl(): string {
  if (import.meta.env.DEV && import.meta.env.VITE_TAURI !== '1') {
    return OI_SERVICE_DEV_PROXY_BASE_URL
  }
  return OI_SERVICE_DIRECT_BASE_URL
}

const MOEX_MONTH_LETTERS: Record<number, string> = {
  1: 'F',
  2: 'G',
  3: 'H',
  4: 'J',
  5: 'K',
  6: 'M',
  7: 'N',
  8: 'Q',
  9: 'U',
  10: 'V',
  11: 'X',
  12: 'Z',
}

const ALOR_BASE_TO_FUTOI_ASSET: Record<string, string> = {
  CNY: 'CR',
  UCNY: 'UC',
  GOLD: 'GD',
  SILV: 'SV',
  PLT: 'PT',
  PLD: 'PD',
  MXI: 'MX',
  MIX: 'MM',
  NASD: 'NA',
  SPYF: 'SP',
  HANG: 'HS',
  SBRF: 'SR',
  GAZR: 'GZ',
}

const MOEX_NAMED_PERPETUAL_OI = new Set([
  'IMOEXF',
  'RGBIF',
  'QQQF',
  'SP500F',
  'SBERF',
  'GAZPF',
  'AMDF',
  'TSLAF',
  'APPF',
  'SNDKF',
  'COHRF',
  'NBISF',
  'HOODF',
  'AMZNF',
  'NFLXF',
  'LITEF',
  'COINF',
  'CVNAF',
  'CRWDF',
  'DASHF',
  'PANWF',
  'SMCIF',
  'UBERF',
  'BSXF',
  'CMGF',
  'LULUF',
  'BTCUSDF',
  'ETHUSDF',
  'SOLUSDF',
  'XRPUSDF',
  'TRXUSDF',
])

/** Событие смены AlgoPack / OI токена в этой вкладке. */
export const OI_SERVICE_TOKEN_CHANGED_EVENT = 'oi-service-token-changed'

/** Чтение токена OI-сервиса: localStorage → VITE_OI_SERVICE_TOKEN (сборка). */
export function getOiServiceToken(): string | null {
  const fromStorage = localStorage.getItem(OI_SERVICE_TOKEN_STORAGE_KEY)?.trim()
  if (fromStorage) {
    return fromStorage
  }
  const fromEnv = import.meta.env.VITE_OI_SERVICE_TOKEN?.trim()
  return fromEnv || null
}

/** Сохранение токена OI-сервиса. */
export function setOiServiceToken(token: string | null): void {
  const trimmed = token?.trim() || ''
  if (trimmed) {
    localStorage.setItem(OI_SERVICE_TOKEN_STORAGE_KEY, trimmed)
  } else {
    localStorage.removeItem(OI_SERVICE_TOKEN_STORAGE_KEY)
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(OI_SERVICE_TOKEN_CHANGED_EVENT))
  }
}

/** История OI для тикера Alor (например, SI-12.26 / CNYRUBF). */
export async function fetchOiHistoryByTicker(symbol: string): Promise<OiHistoryPoint[]> {
  const token = getOiServiceToken()
  if (!token) {
    throw new Error('Не задан токен OI-сервиса')
  }
  const parsed = parseAlorFuturesSymbol(symbol)
  const rows = await fetchRecentFutoiRows(parsed.sectype, token)
  return buildOiHistoryFromFutoi(rows, parsed.moexSecid, parsed.sectype)
}

/**
 * Свежий срез OI за последние `days` календарных дней МСК (для poll последнего поинта).
 */
export async function fetchOiRecentByTicker(
  symbol: string,
  days = 1,
): Promise<OiHistoryPoint[]> {
  const token = getOiServiceToken()
  if (!token) {
    throw new Error('Не задан токен OI-сервиса')
  }
  const lookbackDays = Math.max(1, Math.min(7, Math.floor(days)))
  const parsed = parseAlorFuturesSymbol(symbol)
  const rows = await fetchFutoiRowsForDaysEndingAt(
    parsed.sectype,
    token,
    lookbackDays,
    Math.floor(Date.now() / 1000),
  )
  return buildOiHistoryFromFutoi(rows, parsed.moexSecid, parsed.sectype)
}

/**
 * История OI старше `beforeUnixSec` (для догрузки при скролле влево).
 * Берёт `days` календарных дней МСК, заканчиваясь днём `beforeUnixSec`.
 */
export async function fetchOiHistoryBeforeByTicker(
  symbol: string,
  beforeUnixSec: number,
  days: number,
): Promise<OiHistoryPoint[]> {
  const token = getOiServiceToken()
  if (!token) {
    throw new Error('Не задан токен OI-сервиса')
  }
  if (!(beforeUnixSec > 0) || !(days > 0)) {
    return []
  }
  const lookbackDays = Math.max(1, Math.floor(days))
  const parsed = parseAlorFuturesSymbol(symbol)
  // Конец окна — секунда до границы, чтобы не тянуть уже загруженную точку.
  const endUnixSec = Math.max(1, Math.floor(beforeUnixSec) - 1)
  const rows = await fetchFutoiRowsForDaysEndingAt(
    parsed.sectype,
    token,
    lookbackDays,
    endUnixSec,
  )
  return buildOiHistoryFromFutoi(rows, parsed.moexSecid, parsed.sectype).filter(
    (point) => point.time < beforeUnixSec,
  )
}

/** Сливает новые точки OI в историю (по `time`, новые перезаписывают). */
export function mergeOiHistoryPoints(
  prev: OiHistoryPoint[],
  next: OiHistoryPoint[],
): OiHistoryPoint[] {
  if (next.length === 0) {
    return prev
  }
  if (prev.length === 0) {
    return next
  }
  const byTime = new Map<number, OiHistoryPoint>()
  for (const point of prev) {
    byTime.set(point.time, point)
  }
  for (const point of next) {
    byTime.set(point.time, point)
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time)
}

/** Нативный шаг FUTOI AlgoPack, сек. */
const FUTOI_NATIVE_PERIOD_SEC = 300

/**
 * Нужна ли агрегация FUTOI под ТФ свечей.
 * FUTOI всегда ~5м — на любом более крупном ТФ агрегируем.
 */
export function shouldAggregateOiForChartTf(tf: string): boolean {
  if (tf === 'D' || tf === 'W' || tf === 'M') {
    return true
  }
  const sec = Number(tf)
  return Number.isFinite(sec) && sec > FUTOI_NATIVE_PERIOD_SEC
}

/**
 * Агрегирует снимки OI под времена свечей выбранного ТФ.
 * В каждом баре — последний снимок в полуинтервале [candle[i], candle[i+1]);
 * если в баре пусто — перенос предыдущего значения (дельта 0).
 * Без свечей — bucket по периоду ТФ (для `D` — календарный день МСК).
 */
export function aggregateOiHistoryForChartTf(
  points: readonly OiHistoryPoint[],
  tf: string,
  candleTimes: readonly number[] = [],
): OiHistoryPoint[] {
  if (points.length === 0 || !shouldAggregateOiForChartTf(tf)) {
    return points.length === 0 ? [] : [...points]
  }
  if (candleTimes.length > 0) {
    return aggregateOiToCandleTimes(points, candleTimes)
  }
  const periodSec = oiChartTfPeriodSec(tf)
  if (periodSec == null) {
    return [...points]
  }
  return aggregateOiByPeriod(points, periodSec, tf === 'D' || tf === 'W' || tf === 'M')
}

/** Секунды бара для числового ТФ Alor; для D/W/M — сутки. */
function oiChartTfPeriodSec(tf: string): number | null {
  if (tf === 'D' || tf === 'W' || tf === 'M') {
    return 86_400
  }
  const sec = Number(tf)
  if (!Number.isFinite(sec) || sec <= 0) {
    return null
  }
  return sec
}

/** Последний OI в каждом свечном баре; time = open свечи. */
function aggregateOiToCandleTimes(
  points: readonly OiHistoryPoint[],
  candleTimes: readonly number[],
): OiHistoryPoint[] {
  const times = candleTimes.filter((t) => Number.isFinite(t) && t > 0).slice().sort((a, b) => a - b)
  if (times.length === 0) {
    return []
  }
  const out: OiHistoryPoint[] = []
  let oiIdx = 0
  let carry: OiHistoryPoint | null = null

  while (oiIdx < points.length && points[oiIdx]!.time < times[0]!) {
    carry = points[oiIdx]!
    oiIdx += 1
  }

  for (let c = 0; c < times.length; c += 1) {
    const start = times[c]!
    const end = c + 1 < times.length ? times[c + 1]! : Number.POSITIVE_INFINITY
    let lastInBar: OiHistoryPoint | null = null
    while (oiIdx < points.length && points[oiIdx]!.time < end) {
      const point = points[oiIdx]!
      if (point.time >= start) {
        lastInBar = point
      } else {
        carry = point
      }
      oiIdx += 1
    }
    const source = lastInBar ?? carry
    if (source) {
      out.push({ ...source, time: start })
      carry = source
    }
  }
  return out
}

/**
 * Bucket по периоду: оставляем последний снимок, time = начало бакета.
 * `mskDay` — граница суток по МСК (+03:00).
 */
function aggregateOiByPeriod(
  points: readonly OiHistoryPoint[],
  periodSec: number,
  mskDay: boolean,
): OiHistoryPoint[] {
  const byBucket = new Map<number, OiHistoryPoint>()
  for (const point of points) {
    const bucket = mskDay ? mskDayStartUnix(point.time) : Math.floor(point.time / periodSec) * periodSec
    const prev = byBucket.get(bucket)
    if (!prev || point.time >= prev.time) {
      byBucket.set(bucket, { ...point, time: bucket })
    }
  }
  return [...byBucket.values()].sort((a, b) => a.time - b.time)
}

/** Unix sec начала календарного дня МСК. */
function mskDayStartUnix(unixSec: number): number {
  const mskOffsetSec = 3 * 3600
  const msk = unixSec + mskOffsetSec
  const day = Math.floor(msk / 86_400)
  return day * 86_400 - mskOffsetSec
}

function formatMoexFuturesBase(base: string): string {
  const upper = base.trim().toUpperCase()
  if (upper.length === 2) {
    return `${upper[0]}${upper[1]?.toLowerCase() ?? ''}`
  }
  return upper
}

function resolveFutoiAssetCode(alorBase: string): string {
  const upper = alorBase.trim().toUpperCase()
  return ALOR_BASE_TO_FUTOI_ASSET[upper] ?? upper
}

function parseAlorFuturesSymbol(symbol: string): ParsedFuturesSymbol {
  const trimmed = symbol.trim()
  const match = trimmed.match(/^([A-Za-z0-9]+)-(\d{1,2})\.(\d{2})$/)
  if (match) {
    const base = match[1]!.toUpperCase()
    const month = Number(match[2])
    const yearShort = Number(match[3])
    if (month < 1 || month > 12) {
      throw new Error(`Некорректный месяц в тикере «${symbol}»`)
    }
    const monthLetter = MOEX_MONTH_LETTERS[month]
    if (!monthLetter) {
      throw new Error(`Нет кода месяца MOEX для ${month}`)
    }
    const yearDigit = String(yearShort % 10)
    const moexBase = formatMoexFuturesBase(base)
    const futoiAsset = resolveFutoiAssetCode(base)
    return {
      sectype: futoiAsset.toLowerCase(),
      moexSecid: `${moexBase}${monthLetter}${yearDigit}`,
    }
  }
  const perpetual = parseMoexPerpetualOiSymbol(trimmed)
  if (perpetual) {
    return perpetual
  }
  throw new Error(
    `Некорректный тикер фьючерса «${symbol}», ожидается BASE-M.YY / BASE-MM.YY или вечный (*RUBF / IMOEXF)`,
  )
}

function parseMoexPerpetualOiSymbol(symbol: string): ParsedFuturesSymbol | null {
  const upper = symbol.trim().toUpperCase()
  if (!upper || upper.includes('/') || upper.includes(':')) {
    return null
  }
  const isRubf = /RUBF$/i.test(upper) && upper.length > 4
  if (!isRubf && !MOEX_NAMED_PERPETUAL_OI.has(upper)) {
    return null
  }
  return {
    sectype: upper.toLowerCase(),
    moexSecid: upper,
  }
}

async function fetchRecentFutoiRows(sectype: string, token: string): Promise<FutoiRow[]> {
  return fetchFutoiRowsForDaysEndingAt(
    sectype,
    token,
    OI_HISTORY_LOOKBACK_DAYS,
    Math.floor(Date.now() / 1000),
  )
}

/**
 * FUTOI за N календарных дней МСК, заканчиваясь днём `endUnixSec`
 * (от этой даты к прошлому).
 */
async function fetchFutoiRowsForDaysEndingAt(
  sectype: string,
  token: string,
  lookbackDays: number,
  endUnixSec: number,
): Promise<FutoiRow[]> {
  const rows: FutoiRow[] = []
  let pagesLeft = OI_MAX_PAGES
  const dates = listMskDatesDescendingEndingAt(endUnixSec, lookbackDays)

  for (const date of dates) {
    if (pagesLeft <= 0) {
      break
    }
    const pageRows = await fetchFutoiRowsForDate(sectype, date, token, pagesLeft)
    rows.push(...pageRows.rows)
    pagesLeft -= pageRows.usedPages
  }

  return rows
}

/**
 * YYYY-MM-DD за `days` дней МСК, заканчиваясь календарным днём `endUnixSec`,
 * от этой даты к прошлому.
 */
function listMskDatesDescendingEndingAt(endUnixSec: number, days: number): string[] {
  const count = Math.max(1, days)
  const endMs = Math.max(0, Math.floor(endUnixSec) * 1000)
  const out: string[] = []
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  for (let i = 0; i < count; i++) {
    const ms = endMs - i * 24 * 60 * 60 * 1000
    out.push(formatter.format(new Date(ms)))
  }
  return out
}

/** GET JSON: в Tauri — через Rust (CORS/TLS), иначе browser fetch. */
async function fetchOiJson(url: string, token: string): Promise<unknown> {
  if (useTauriOiProxy()) {
    const absoluteUrl = url.startsWith('http')
      ? url
      : url.replace(/^\/oi-api/, 'https://apim.moex.com')
    let body: string
    try {
      body = await invoke<string>('fetch_moex_oi', { url: absoluteUrl, token })
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      throw new Error(`[tauri-invoke] ${message}`)
    }
    if (typeof body !== 'string') {
      throw new Error(`[tauri-invoke] ожидалась string, получено ${typeof body}`)
    }
    try {
      return JSON.parse(body) as unknown
    } catch {
      throw new Error(`OI-сервис вернул не JSON: ${body.slice(0, 120)}`)
    }
  }
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  })
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`OI-сервис HTTP ${response.status}: ${text.slice(0, 240)}`)
  }
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new Error(
      `OI-сервис вернул не JSON (browser fetch ${response.status}): ${text.slice(0, 120)}`,
    )
  }
}

async function fetchFutoiRowsForDate(
  sectype: string,
  date: string,
  token: string,
  maxPages: number,
): Promise<{ rows: FutoiRow[]; usedPages: number }> {
  const rows: FutoiRow[] = []
  let start = 0
  let usedPages = 0
  while (usedPages < maxPages) {
    const params = new URLSearchParams({
      from: date,
      till: date,
      start: String(start),
      limit: String(OI_PAGE_LIMIT),
    })
    const url = `${getOiServiceBaseUrl()}/analyticalproducts/futoi/securities/${encodeURIComponent(sectype)}.json?${params.toString()}`
    const payload = (await fetchOiJson(url, token)) as {
      futoi?: { columns?: string[]; data?: unknown[][] }
    }
    const page = normalizeIssTable(payload.futoi).map((item) => item as FutoiRow)
    if (page.length === 0) {
      break
    }
    rows.push(...page)
    usedPages += 1
    if (page.length < OI_PAGE_LIMIT) {
      break
    }
    start += page.length
  }
  return { rows, usedPages }
}

function normalizeIssTable(
  table: { columns?: string[]; data?: unknown[][] } | undefined,
): Record<string, unknown>[] {
  if (!table?.columns?.length || !Array.isArray(table.data)) {
    return []
  }
  const columns = table.columns
  return table.data.map((row) => {
    const item: Record<string, unknown> = {}
    for (let i = 0; i < columns.length; i++) {
      item[columns[i]!] = row[i]
    }
    return item
  })
}

function buildOiHistoryFromFutoi(rows: FutoiRow[], moexSecid: string, sectype: string): OiHistoryPoint[] {
  const assetRows = rows.filter((row) => matchesFutoiAssetTicker(String(row.ticker ?? ''), sectype))
  const contractRows =
    assetRows.length > 0
      ? assetRows
      : rows.filter((row) => String(row.ticker ?? '').trim().toUpperCase() === moexSecid.trim().toUpperCase())

  const byTime = new Map<
    number,
    {
      fizLong: number
      fizShort: number
      yurLong: number
      yurShort: number
      hasFiz: boolean
      hasYur: boolean
      legacy: boolean
    }
  >()
  for (const row of contractRows) {
    const time = futoiRowToUnixSec(row)
    if (time == null) {
      continue
    }
    const current = byTime.get(time) ?? {
      fizLong: 0,
      fizShort: 0,
      yurLong: 0,
      yurShort: 0,
      hasFiz: false,
      hasYur: false,
      legacy: false,
    }
    const clgroup = String(row.clgroup ?? '').trim().toUpperCase()
    const hasLegacy = row.iz_long != null || row.fl_long != null

    if (hasLegacy) {
      current.fizLong = finiteOrZero(row.iz_long)
      current.fizShort = Math.abs(finiteOrZero(row.iz_short))
      current.yurLong = finiteOrZero(row.fl_long)
      current.yurShort = Math.abs(finiteOrZero(row.fl_short))
      current.hasFiz = true
      current.hasYur = true
      current.legacy = true
      byTime.set(time, current)
      continue
    }

    if (clgroup === 'FIZ') {
      current.fizLong = finiteOrZero(row.pos_long)
      current.fizShort = Math.abs(finiteOrZero(row.pos_short))
      current.hasFiz = true
    } else if (clgroup === 'YUR') {
      current.yurLong = finiteOrZero(row.pos_long)
      current.yurShort = Math.abs(finiteOrZero(row.pos_short))
      current.hasYur = true
    }
    byTime.set(time, current)
  }

  let completeCount = 0
  for (const value of byTime.values()) {
    if (value.legacy || (value.hasFiz && value.hasYur)) {
      completeCount += 1
    }
  }

  const points: OiHistoryPoint[] = []
  for (const [time, value] of byTime.entries()) {
    const complete = value.legacy || (value.hasFiz && value.hasYur)
    if (!complete && completeCount > 0) {
      continue
    }
    points.push({
      time,
      fizLong: value.fizLong,
      fizShort: value.fizShort,
      yurLong: value.yurLong,
      yurShort: value.yurShort,
      value: value.fizLong + value.yurLong,
    })
  }

  points.sort((a, b) => a.time - b.time)
  return dropOiTrailingSpikes(points, 0.5)
}

function dropOiTrailingSpikes(points: OiHistoryPoint[], minRatio: number): OiHistoryPoint[] {
  const ratio = minRatio > 0 && minRatio < 1 ? minRatio : 0.5
  const out = [...points]
  while (out.length >= 2) {
    const last = out[out.length - 1]!
    const prev = out[out.length - 2]!
    if (
      isSpikeDown(prev.value, last.value, ratio) ||
      isSpikeDown(prev.fizLong, last.fizLong, ratio) ||
      isSpikeDown(prev.yurLong, last.yurLong, ratio)
    ) {
      out.pop()
      continue
    }
    break
  }
  return out
}

function isSpikeDown(prev: number, last: number, minRatio: number): boolean {
  if (!(prev > 0)) {
    return false
  }
  return last < prev * minRatio
}

function futoiRowToUnixSec(row: FutoiRow): number | null {
  const date = String(row.tradedate ?? '').trim()
  const rawTime = String(row.tradetime ?? '00:00:00').trim() || '00:00:00'
  if (!date) {
    return null
  }
  const time = rawTime.length === 5 ? `${rawTime}:00` : rawTime
  const iso = `${date}T${time}+03:00`
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) {
    return null
  }
  return Math.floor(ms / 1000)
}

function matchesFutoiAssetTicker(ticker: string, sectype: string): boolean {
  const t = ticker.trim().toUpperCase()
  const asset = sectype.trim()
  if (!t || !asset) {
    return false
  }
  if (t === asset.toUpperCase()) {
    return true
  }
  return t === formatMoexFuturesBase(asset).toUpperCase()
}

function finiteOrZero(value: unknown): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

