import { describe, expect, it } from 'vitest'
import { parseCbrKeyRatePercentFromSoapXml } from './cbr-key-rate'

describe('parseCbrKeyRatePercentFromSoapXml', () => {
  it('берёт первую Rate из SOAP', () => {
    const xml = `<?xml version="1.0"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <KeyRateXMLResponse xmlns="http://web.cbr.ru/">
      <KeyRateXMLResult>
        <KS><KR><DT>2024-01-01</DT><Rate>16,00</Rate></KR>
        <KR><DT>2024-06-01</DT><Rate>18,00</Rate></KR></KS>
      </KeyRateXMLResult>
    </KeyRateXMLResponse>
  </soap:Body>
</soap:Envelope>`
    expect(parseCbrKeyRatePercentFromSoapXml(xml)).toBe(16)
  })
})
