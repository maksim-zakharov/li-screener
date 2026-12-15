import { isTauriShell } from '@/tauri/is-tauri-shell'

/**
 * Fallback Fed Funds (доля), если NY Fed недоступен.
 * Как в smartmoney `FED_FUNDS_FALLBACK_ANNUAL`.
 */
export const FED_FUNDS_FALLBACK_ANNUAL = 0.043

const NY_FED_RATES_LATEST_PATH = '/api/rates/all/latest.json'
const NY_FED_RATES_DIRECT_URL = `https://markets.newyorkfed.org${NY_FED_RATES_LATEST_PATH}`
const NY_FED_RATES_VITE_URL = `/nyfed-api${NY_FED_RATES_LATEST_PATH}`
const FED_FUNDS_LS_KEY = 'chart-fair-fed-funds-annual'

/** Предпочитаемый тип ставки USD (Effective Federal Funds Rate). */
const PREFERRED_RATE_TYPES = ['EFFR', 'SOFR', 'OBFR'] as const

/**
 * Достаёт percentRate из ответа NY Fed `refRates`.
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
    const raw = (row as { percentRate?: unknown; percent?: unknown }).percentRate
      ?? (row as { percent?: unknown }).percent
    const percent = typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? '').replace(',', '.'))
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

async function fetchNyFedRatesJson(url: string): Promise<unknown> {
  const res = await fetch(url, { method: 'GET' })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`)
  }
  return res.json()
}

async function fetchNyFedRatesPayload(): Promise<unknown> {
  if (isTauriShell()) {
    return fetchNyFedRatesJson(NY_FED_RATES_DIRECT_URL)
  }
  if (import.meta.env.DEV) {
    return fetchNyFedRatesJson(NY_FED_RATES_VITE_URL)
  }
  try {
    return await fetchNyFedRatesJson(NY_FED_RATES_DIRECT_URL)
  } catch {
    const { fetchJson } = await import('@/query/fetch-json')
    const { unwrapCryptoProxyResponseBody } = await import(
      '@/api/common/unwrap-crypto-proxy-response'
    )
    const payload = await fetchJson<unknown>({
      path: '/crypto/proxy',
      method: 'POST',
      body: {
        method: 'GET',
        url: NY_FED_RATES_DIRECT_URL,
      },
    })
    const unwrapped = unwrapCryptoProxyResponseBody(payload)
    if (typeof unwrapped === 'string') {
      return JSON.parse(unwrapped) as unknown
    }
    return unwrapped
  }
}

/**
 * Ставка USD как доля (0.043 = 4.3%): живой EFFR с NY Fed.
 * При ошибке — localStorage, затем {@link FED_FUNDS_FALLBACK_ANNUAL}.
 */
export async function fetchFedFundsAnnual(): Promise<number> {
  try {
    const payload = await fetchNyFedRatesPayload()
    const percent = parseNyFedFundsPercentFromJson(payload)
    if (percent == null) {
      throw new Error('Не удалось парсить EFFR/SOFR')
    }
    const annual = percent / 100
    try {
      localStorage.setItem(FED_FUNDS_LS_KEY, String(annual))
    } catch {
      // ignore
    }
    return annual
  } catch {
    try {
      const cached = Number.parseFloat(localStorage.getItem(FED_FUNDS_LS_KEY) ?? '')
      if (Number.isFinite(cached) && cached > 0) {
        return cached
      }
    } catch {
      // ignore
    }
    return FED_FUNDS_FALLBACK_ANNUAL
  }
}
