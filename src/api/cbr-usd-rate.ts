import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Прямой JSON ЦБ (cbr-xml-daily). */
const CBR_USD_DIRECT_URL = 'https://www.cbr-xml-daily.ru/daily_json.js'
/** Dev proxy — без CORS. */
const CBR_USD_VITE_URL = '/cbr-xml-daily/daily_json.js'
const CBR_USD_LS_KEY = 'li-screener.cbr-usd-rub'
/** Fallback, если ЦБ недоступен. */
export const CBR_USD_RUB_FALLBACK = 90

let cachedRate: { value: number; expiresAt: number } | null = null
let inflight: Promise<number> | null = null

const CACHE_TTL_MS = 60 * 60_000

/**
 * Объём 1 контракта в ₽ для USD/USDT-ноги: last × курс ЦБ USD/RUB.
 */
export function calcUsdQuotedContractVolumeRub(
  lastPriceUsd: number,
  usdRubRate: number,
): number | null {
  if (!(lastPriceUsd > 0) || !Number.isFinite(lastPriceUsd)) {
    return null
  }
  if (!(usdRubRate > 0) || !Number.isFinite(usdRubRate)) {
    return null
  }
  return lastPriceUsd * usdRubRate
}

function resolveCbrUsdUrl(): string {
  if (isTauriShell()) {
    return CBR_USD_DIRECT_URL
  }
  if (import.meta.env.DEV) {
    return CBR_USD_VITE_URL
  }
  return CBR_USD_DIRECT_URL
}

function cacheUsdRate(value: number): void {
  try {
    localStorage.setItem(CBR_USD_LS_KEY, String(value))
  } catch {
    // ignore
  }
}

function readCachedUsdRate(): number | null {
  try {
    const raw = Number.parseFloat(localStorage.getItem(CBR_USD_LS_KEY) ?? '')
    if (Number.isFinite(raw) && raw > 0) {
      return raw
    }
  } catch {
    // ignore
  }
  return null
}

/**
 * Курс USD/RUB ЦБ (cbr-xml-daily). Кэш 1ч + localStorage fallback.
 */
export async function fetchCbrUsdRubRate(): Promise<number> {
  const now = Date.now()
  if (cachedRate && cachedRate.expiresAt > now) {
    return cachedRate.value
  }
  if (inflight) {
    return inflight
  }
  inflight = (async () => {
    try {
      let rate: number | null = null
      if (!isTauriShell() && !import.meta.env.DEV) {
        try {
          const { fetchJson } = await import('@/query/fetch-json')
          const { unwrapCryptoProxyResponseBody } = await import(
            '@/api/common/unwrap-crypto-proxy-response'
          )
          const payload = (await fetchJson({
            path: '/crypto/proxy',
            method: 'POST',
            body: {
              method: 'GET',
              url: CBR_USD_DIRECT_URL,
            },
          })) as unknown
          const unwrapped = unwrapCryptoProxyResponseBody(payload)
          const body =
            typeof unwrapped === 'string' ? JSON.parse(unwrapped) : (unwrapped as Record<string, unknown>)
          rate = Number((body as { Valute?: { USD?: { Value?: number } } })?.Valute?.USD?.Value)
        } catch (error) {
          console.warn('ЦБ USD через proxy:', error)
        }
      }
      if (!(rate != null && rate > 0)) {
        const response = await fetch(resolveCbrUsdUrl())
        if (!response.ok) {
          throw new Error(`CBR USD HTTP ${response.status}`)
        }
        const body = (await response.json()) as { Valute?: { USD?: { Value?: number } } }
        rate = Number(body.Valute?.USD?.Value)
      }
      if (!(rate != null && rate > 0) || !Number.isFinite(rate)) {
        throw new Error('CBR USD: пустой Value')
      }
      cachedRate = { value: rate, expiresAt: Date.now() + CACHE_TTL_MS }
      cacheUsdRate(rate)
      return rate
    } catch (error) {
      console.warn('ЦБ USD/RUB:', error)
      return readCachedUsdRate() ?? CBR_USD_RUB_FALLBACK
    } finally {
      inflight = null
    }
  })()
  return inflight
}
