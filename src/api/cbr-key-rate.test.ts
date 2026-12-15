import { describe, expect, it } from 'vitest'
import {
  parseCbrKeyRateHistoryPercentFromSoapXml,
  parseCbrKeyRatePercentFromSoapXml,
} from './cbr-key-rate'

const SAMPLE_XML = `<?xml version="1.0"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <KeyRateXMLResponse xmlns="http://web.cbr.ru/">
      <KeyRateXMLResult>
        <KS><KR><DT>2024-01-01T00:00:00+03:00</DT><Rate>16,00</Rate></KR>
        <KR><DT>2024-06-01T00:00:00+03:00</DT><Rate>18,00</Rate></KR>
        <KR><DT>2025-01-15T00:00:00+03:00</DT><Rate>21,00</Rate></KR></KS>
      </KeyRateXMLResult>
    </KeyRateXMLResponse>
  </soap:Body>
</soap:Envelope>`

describe('parseCbrKeyRatePercentFromSoapXml', () => {
  it('берёт последнюю (актуальную) Rate из SOAP', () => {
    expect(parseCbrKeyRatePercentFromSoapXml(SAMPLE_XML)).toBe(21)
  })
})

describe('parseCbrKeyRateHistoryPercentFromSoapXml', () => {
  it('парсит все DT+Rate', () => {
    expect(parseCbrKeyRateHistoryPercentFromSoapXml(SAMPLE_XML)).toEqual([
      { day: '2024-01-01', percent: 16 },
      { day: '2024-06-01', percent: 18 },
      { day: '2025-01-15', percent: 21 },
    ])
  })
})
