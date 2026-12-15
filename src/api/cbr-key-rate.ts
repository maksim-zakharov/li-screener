import dayjs from 'dayjs'
import { isTauriShell } from '@/tauri/is-tauri-shell'

const CBR_KEY_RATE_PATH = '/DailyInfoWebServ/DailyInfo.asmx'
const CBR_KEY_RATE_DIRECT_URL = `https://www.cbr.ru${CBR_KEY_RATE_PATH}`
const CBR_KEY_RATE_VITE_URL = `/cbr-api${CBR_KEY_RATE_PATH}`
const CBR_KEY_RATE_LS_KEY = 'chart-fair-cbr-key-rate'

/**
 * Fallback, если SOAP ЦБ недоступен (CORS / proxy).
 * Актуально держать около действующей ключевой ставки.
 */
export const CBR_KEY_RATE_FALLBACK_ANNUAL = 0.16

/**
 * Парсит ключевую ставку (%) из SOAP KeyRateXML.
 */
export function parseCbrKeyRatePercentFromSoapXml(xml: string): number | null {
  const innerMatch = xml.match(/<KeyRateXMLResult>([\s\S]*?)<\/KeyRateXMLResult>/i)
  const source = innerMatch?.[1] ?? xml
  const rateRegex = /<Rate>(\d{1,2}[.,]\d{1,2})<\/Rate>/gi
  const firstMatch = rateRegex.exec(source)
  if (!firstMatch?.[1]) {
    return null
  }
  const ratePercent = Number.parseFloat(firstMatch[1].replace(',', '.'))
  return Number.isFinite(ratePercent) && ratePercent > 0 ? ratePercent : null
}

function buildCbrKeyRateSoapEnvelope(): string {
  const now = dayjs()
  const fromDate = now.subtract(1, 'year').toDate().toISOString()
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
  if (isTauriShell()) {
    return postCbrKeyRateSoap(CBR_KEY_RATE_DIRECT_URL)
  }
  if (import.meta.env.DEV) {
    return postCbrKeyRateSoap(CBR_KEY_RATE_VITE_URL)
  }
  const { fetchJson } = await import('@/query/fetch-json')
  const { unwrapCryptoProxyResponseBody } = await import(
    '@/api/common/unwrap-crypto-proxy-response'
  )
  const payload = await fetchJson<unknown>({
    path: '/crypto/proxy',
    method: 'POST',
    body: {
      method: 'POST',
      url: CBR_KEY_RATE_DIRECT_URL,
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        SOAPAction: 'http://web.cbr.ru/KeyRateXML',
      },
      body: buildCbrKeyRateSoapEnvelope(),
    },
  })
  const unwrapped = unwrapCryptoProxyResponseBody(payload)
  return typeof unwrapped === 'string' ? unwrapped : String(unwrapped ?? '')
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
    try {
      localStorage.setItem(CBR_KEY_RATE_LS_KEY, String(annual))
    } catch {
      // ignore
    }
    return annual
  } catch {
    try {
      const cached = Number.parseFloat(localStorage.getItem(CBR_KEY_RATE_LS_KEY) ?? '')
      if (Number.isFinite(cached) && cached > 0) {
        return cached
      }
    } catch {
      // ignore
    }
    return CBR_KEY_RATE_FALLBACK_ANNUAL
  }
}
