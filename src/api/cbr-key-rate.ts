import dayjs from 'dayjs'
import {
  buildFairRateSeries,
  type FairRateSeries,
} from '@/chart/fair-rate-series'
import { isTauriShell } from '@/tauri/is-tauri-shell'

const CBR_KEY_RATE_PATH = '/DailyInfoWebServ/DailyInfo.asmx'
const CBR_KEY_RATE_DIRECT_URL = `https://www.cbr.ru${CBR_KEY_RATE_PATH}`
const CBR_KEY_RATE_VITE_URL = `/cbr-api${CBR_KEY_RATE_PATH}`
/** v2 — сброс кэша после ошибочного fallback 16%. */
const CBR_KEY_RATE_LS_KEY = 'chart-fair-cbr-key-rate-v2'
/** Глубина истории ключевой ставки для fair-кривой. */
const CBR_KEY_RATE_HISTORY_YEARS = 3

/**
 * Fallback, если SOAP ЦБ недоступен (CORS / proxy).
 * Актуально держать около действующей ключевой ставки.
 */
export const CBR_KEY_RATE_FALLBACK_ANNUAL = 0.14

/**
 * Все пары DT+Rate из SOAP KeyRateXML (проценты).
 */
export function parseCbrKeyRateHistoryPercentFromSoapXml(
  xml: string,
): Array<{ day: string; percent: number }> {
  const innerMatch = xml.match(/<KeyRateXMLResult>([\s\S]*?)<\/KeyRateXMLResult>/i)
  const source = innerMatch?.[1] ?? xml
  const out: Array<{ day: string; percent: number }> = []
  const pairRegex = /<DT>([^<]+)<\/DT>\s*<Rate>([^<]+)<\/Rate>/gi
  let match: RegExpExecArray | null
  while ((match = pairRegex.exec(source)) != null) {
    const dayRaw = (match[1] ?? '').trim()
    const day = dayRaw.slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      continue
    }
    const percent = Number.parseFloat(String(match[2] ?? '').replace(',', '.'))
    if (!(Number.isFinite(percent) && percent > 0)) {
      continue
    }
    out.push({ day, percent })
  }
  return out
}

/**
 * Актуальная ключевая ставка (%) — последняя точка истории.
 */
export function parseCbrKeyRatePercentFromSoapXml(xml: string): number | null {
  const history = parseCbrKeyRateHistoryPercentFromSoapXml(xml)
  if (history.length === 0) {
    return null
  }
  history.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
  return history[history.length - 1]!.percent
}

function buildCbrKeyRateSoapEnvelope(): string {
  const now = dayjs()
  const fromDate = now.subtract(CBR_KEY_RATE_HISTORY_YEARS, 'year').toDate().toISOString()
  const toDate = now.toDate().toISOString()
  return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <KeyRateXML xmlns="http://web.cbr.ru/">
      <fromDate>${fromDate}</fromDate>
      <ToDate>${toDate}</ToDate>
    </KeyRateXML>
  </soap:Body>
</soap:Envelope>`
}

async function postCbrKeyRateSoap(url: string): Promise<string> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      SOAPAction: 'http://web.cbr.ru/KeyRateXML',
    },
    body: buildCbrKeyRateSoapEnvelope(),
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`)
  }
  return res.text()
}

async function fetchCbrKeyRateXml(): Promise<string> {
  const soapBody = buildCbrKeyRateSoapEnvelope()
  // DEV / tauri:dev — vite `/cbr-api` (WebView 127.0.0.1 иначе падает на cbr.ru).
  if (import.meta.env.DEV) {
    return postCbrKeyRateSoap(CBR_KEY_RATE_VITE_URL)
  }
  if (isTauriShell()) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<string>('fetch_cbr_key_rate', { body: soapBody })
  }
  const { fetchJson } = await import('@/query/fetch-json')
  const { unwrapCryptoProxyResponseBody } = await import(
    '@/api/common/unwrap-crypto-proxy-response'
  )
  const payload = (await fetchJson({
    path: '/crypto/proxy',
    method: 'POST',
    body: {
      method: 'POST',
      url: CBR_KEY_RATE_DIRECT_URL,
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        SOAPAction: 'http://web.cbr.ru/KeyRateXML',
      },
      body: soapBody,
    },
  })) as unknown
  const unwrapped = unwrapCryptoProxyResponseBody(payload)
  return typeof unwrapped === 'string' ? unwrapped : String(unwrapped ?? '')
}

function cacheCbrKeyRateAnnual(annual: number): void {
  try {
    localStorage.setItem(CBR_KEY_RATE_LS_KEY, String(annual))
  } catch {
    // ignore
  }
}

function readCachedCbrKeyRateAnnual(): number | null {
  try {
    const cached = Number.parseFloat(localStorage.getItem(CBR_KEY_RATE_LS_KEY) ?? '')
    if (Number.isFinite(cached) && cached > 0) {
      return cached
    }
  } catch {
    // ignore
  }
  return null
}

/**
 * Ключевая ставка ЦБ как доля (0.16 = 16%).
 * Tauri — напрямую; Vite DEV — `/cbr-api`; prod — `/crypto/proxy`.
 * При ошибке — localStorage, затем {@link CBR_KEY_RATE_FALLBACK_ANNUAL}.
 */
export async function fetchCbrKeyRateAnnual(): Promise<number> {
  try {
    const xml = await fetchCbrKeyRateXml()
    const percent = parseCbrKeyRatePercentFromSoapXml(xml)
    if (percent == null) {
      throw new Error('Не удалось парсить ставку ЦБ')
    }
    const annual = percent / 100
    cacheCbrKeyRateAnnual(annual)
    return annual
  } catch {
    return readCachedCbrKeyRateAnnual() ?? CBR_KEY_RATE_FALLBACK_ANNUAL
  }
}

/**
 * История ключевой ставки ЦБ для as-of по дате бара.
 */
export async function fetchCbrKeyRateSeries(): Promise<FairRateSeries> {
  try {
    const xml = await fetchCbrKeyRateXml()
    const history = parseCbrKeyRateHistoryPercentFromSoapXml(xml)
    if (history.length === 0) {
      throw new Error('Пустая история ключевой ставки ЦБ')
    }
    const series = buildFairRateSeries(
      history.map((row) => ({ day: row.day, annual: row.percent / 100 })),
      CBR_KEY_RATE_FALLBACK_ANNUAL,
    )
    if (series.points.length > 0) {
      cacheCbrKeyRateAnnual(series.points[series.points.length - 1]!.annual)
    }
    return series
  } catch {
    const cached = readCachedCbrKeyRateAnnual()
    const fallback = cached ?? CBR_KEY_RATE_FALLBACK_ANNUAL
    return buildFairRateSeries(
      cached != null ? [{ day: '1970-01-01', annual: cached }] : [],
      fallback,
    )
  }
}
