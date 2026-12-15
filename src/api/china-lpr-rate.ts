import { isTauriShell } from '@/tauri/is-tauri-shell'

const CHINA_LPR_PATH = '/r/cms/www/chinamoney/data/currency/bk-lpr.json'
const CHINA_LPR_DIRECT_URL = `https://www.chinamoney.com.cn${CHINA_LPR_PATH}`
const CHINA_LPR_VITE_URL = `/chinamoney-api${CHINA_LPR_PATH}`
const CHINA_LPR_LS_KEY = 'chart-fair-china-lpr-1y'

/** Fallback LPR 1Y (~3%). */
export const CHINA_LPR_FALLBACK_ANNUAL = 0.03

/**
 * Парсит LPR 1Y (%) из JSON chinamoney bk-lpr.
 */
export function parseChinaLpr1YPercentFromJson(payload: unknown): number | null {
  if (!payload || typeof payload !== 'object') {
    return null
  }
  const records = (payload as { records?: unknown }).records
  if (!Array.isArray(records)) {
    return null
  }
  const oneY = records.find(
    (row) =>
      row &&
      typeof row === 'object' &&
      String((row as { termCode?: unknown }).termCode).toUpperCase() === '1Y',
  ) as { shibor?: unknown } | undefined
  const raw = oneY?.shibor ?? null
  if (raw == null) {
    return null
  }
  const percent = Number.parseFloat(String(raw).replace(',', '.'))
  return Number.isFinite(percent) && percent > 0 ? percent : null
}

async function fetchChinaLprJson(url: string): Promise<unknown> {
  const res = await fetch(url, { method: 'GET' })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`)
  }
  return res.json()
}

async function fetchChinaLprPayload(): Promise<unknown> {
  if (isTauriShell()) {
    return fetchChinaLprJson(CHINA_LPR_DIRECT_URL)
  }
  if (import.meta.env.DEV) {
    return fetchChinaLprJson(CHINA_LPR_VITE_URL)
  }
  const { fetchJson } = await import('@/query/fetch-json')
  const { unwrapCryptoProxyResponseBody } = await import(
    '@/api/common/unwrap-crypto-proxy-response'
  )
  const raw = (await fetchJson({
    path: '/crypto/proxy',
    method: 'POST',
    body: {
      method: 'GET',
      url: CHINA_LPR_DIRECT_URL,
    },
  })) as unknown
  let payload = unwrapCryptoProxyResponseBody(raw)
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload) as unknown
    } catch {
      // leave string
    }
  }
  return payload
}

/**
 * LPR 1Y Китая как доля (0.03 = 3%).
 * Tauri — напрямую; Vite DEV — `/chinamoney-api`; prod — `/crypto/proxy`.
 */
export async function fetchChinaLprAnnual(): Promise<number> {
  try {
    const payload = await fetchChinaLprPayload()
    const percent = parseChinaLpr1YPercentFromJson(payload)
    if (percent == null) {
      throw new Error('Не удалось парсить LPR Китая')
    }
    const annual = percent / 100
    try {
      localStorage.setItem(CHINA_LPR_LS_KEY, String(annual))
    } catch {
      // ignore
    }
    return annual
  } catch {
    try {
      const cached = Number.parseFloat(localStorage.getItem(CHINA_LPR_LS_KEY) ?? '')
      if (Number.isFinite(cached) && cached > 0) {
        return cached
      }
    } catch {
      // ignore
    }
    return CHINA_LPR_FALLBACK_ANNUAL
  }
}
