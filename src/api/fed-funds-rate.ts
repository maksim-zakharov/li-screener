import dayjs from 'dayjs'
import {
  buildFairRateSeries,
  type FairRateSeries,
} from '@/chart/fair-rate-series'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/**
 * Fallback Fed Funds (доля), если NY Fed недоступен.
 * Как в smartmoney `FED_FUNDS_FALLBACK_ANNUAL`.
 */
export const FED_FUNDS_FALLBACK_ANNUAL = 0.043

const NY_FED_RATES_LATEST_PATH = '/api/rates/all/latest.json'
const NY_FED_EFFR_SEARCH_PATH = '/api/rates/unsecured/effr/search.json'
const NY_FED_RATES_DIRECT_BASE = 'https://markets.newyorkfed.org'
const NY_FED_RATES_VITE_BASE = '/nyfed-api'
const FED_FUNDS_LS_KEY = 'chart-fair-fed-funds-annual'
/** Глубина истории EFFR для fair-кривой. */
const FED_FUNDS_HISTORY_YEARS = 3

/** Предпочитаемый тип ставки USD (Effective Federal Funds Rate). */
const PREFERRED_RATE_TYPES = ['EFFR', 'SOFR', 'OBFR'] as const

/**
 * Достаёт percentRate из ответа NY Fed `refRates` (latest).
 * Приоритет: EFFR → SOFR → OBFR.
 */
export function parseNyFedFundsPercentFromJson(payload: unknown): number | null {
  if (!payload || typeof payload !== 'object') {
    return null
  }
  const rows = (payload as { refRates?: unknown }).refRates
  if (!Array.isArray(rows)) {
    return null
  }
  const byType = new Map<string, number>()
  for (const row of rows) {
    if (!row || typeof row !== 'object') {
      continue
    }
    const type = String((row as { type?: unknown }).type ?? '')
      .trim()
      .toUpperCase()
    const raw =
      (row as { percentRate?: unknown; percent?: unknown }).percentRate ??
      (row as { percent?: unknown }).percent
    const percent =
      typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? '').replace(',', '.'))
    if (type && Number.isFinite(percent) && percent > 0) {
      byType.set(type, percent)
    }
  }
  for (const type of PREFERRED_RATE_TYPES) {
    const percent = byType.get(type)
    if (percent != null) {
      return percent
    }
  }
  return null
}

/**
 * История EFFR из search.json: effectiveDate + percentRate.
 */
export function parseNyFedFundsHistoryPercentFromJson(
  payload: unknown,
): Array<{ day: string; percent: number }> {
  if (!payload || typeof payload !== 'object') {
    return []
  }
  const rows = (payload as { refRates?: unknown }).refRates
  if (!Array.isArray(rows)) {
    return []
  }
  const out: Array<{ day: string; percent: number }> = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') {
      continue
    }
    const type = String((row as { type?: unknown }).type ?? 'EFFR')
      .trim()
      .toUpperCase()
    if (type && type !== 'EFFR') {
      continue
    }
    const dayRaw = String(
      (row as { effectiveDate?: unknown; date?: unknown }).effectiveDate ??
        (row as { date?: unknown }).date ??
        '',
    ).trim()
    const day = dayRaw.slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      continue
    }
    const raw =
      (row as { percentRate?: unknown; percent?: unknown }).percentRate ??
      (row as { percent?: unknown }).percent
    const percent =
      typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? '').replace(',', '.'))
    if (!(Number.isFinite(percent) && percent > 0)) {
      continue
    }
    out.push({ day, percent })
  }
  return out
}

async function fetchNyFedJson(url: string): Promise<unknown> {
  const res = await fetch(url, { method: 'GET' })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`)
  }
  return res.json()
}

async function fetchNyFedPayload(pathWithQuery: string): Promise<unknown> {
  const path = pathWithQuery.startsWith('/') ? pathWithQuery : `/${pathWithQuery}`
  const directUrl = `${NY_FED_RATES_DIRECT_BASE}${path}`
  const viteUrl = `${NY_FED_RATES_VITE_BASE}${path}`
  // DEV / tauri:dev — vite `/nyfed-api`.
  if (import.meta.env.DEV) {
    return fetchNyFedJson(viteUrl)
  }
  if (isTauriShell()) {
    const { invoke } = await import('@tauri-apps/api/core')
    const text = await invoke<string>('fetch_nyfed_json', { url: directUrl })
    return JSON.parse(text) as unknown
  }
  try {
    return await fetchNyFedJson(directUrl)
  } catch {
    const { fetchJson } = await import('@/query/fetch-json')
    const { unwrapCryptoProxyResponseBody } = await import(
      '@/api/common/unwrap-crypto-proxy-response'
    )
    const payload = (await fetchJson({
      path: '/crypto/proxy',
      method: 'POST',
      body: {
        method: 'GET',
        url: directUrl,
      },
    })) as unknown
    const unwrapped = unwrapCryptoProxyResponseBody(payload)
    if (typeof unwrapped === 'string') {
      return JSON.parse(unwrapped) as unknown
    }
    return unwrapped
  }
}

function cacheFedFundsAnnual(annual: number): void {
  try {
    localStorage.setItem(FED_FUNDS_LS_KEY, String(annual))
  } catch {
    // ignore
  }
}

function readCachedFedFundsAnnual(): number | null {
  try {
    const cached = Number.parseFloat(localStorage.getItem(FED_FUNDS_LS_KEY) ?? '')
    if (Number.isFinite(cached) && cached > 0) {
      return cached
    }
  } catch {
    // ignore
  }
  return null
}

/**
 * Ставка USD как доля (0.043 = 4.3%): живой EFFR с NY Fed.
 * При ошибке — localStorage, затем {@link FED_FUNDS_FALLBACK_ANNUAL}.
 */
export async function fetchFedFundsAnnual(): Promise<number> {
  try {
    const payload = await fetchNyFedPayload(NY_FED_RATES_LATEST_PATH)
    const percent = parseNyFedFundsPercentFromJson(payload)
    if (percent == null) {
      throw new Error('Не удалось парсить EFFR/SOFR')
    }
    const annual = percent / 100
    cacheFedFundsAnnual(annual)
    return annual
  } catch {
    return readCachedFedFundsAnnual() ?? FED_FUNDS_FALLBACK_ANNUAL
  }
}

/**
 * История EFFR для as-of по дате бара.
 */
export async function fetchFedFundsSeries(): Promise<FairRateSeries> {
  const endDate = dayjs().format('YYYY-MM-DD')
  const startDate = dayjs().subtract(FED_FUNDS_HISTORY_YEARS, 'year').format('YYYY-MM-DD')
  const searchPath = `${NY_FED_EFFR_SEARCH_PATH}?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`
  try {
    const payload = await fetchNyFedPayload(searchPath)
    const history = parseNyFedFundsHistoryPercentFromJson(payload)
    if (history.length === 0) {
      throw new Error('Пустая история EFFR')
    }
    const series = buildFairRateSeries(
      history.map((row) => ({ day: row.day, annual: row.percent / 100 })),
      FED_FUNDS_FALLBACK_ANNUAL,
    )
    if (series.points.length > 0) {
      cacheFedFundsAnnual(series.points[series.points.length - 1]!.annual)
    }
    return series
  } catch {
    const latest = await fetchFedFundsAnnual().catch(() => FED_FUNDS_FALLBACK_ANNUAL)
    return buildFairRateSeries([{ day: '1970-01-01', annual: latest }], latest)
  }
}
