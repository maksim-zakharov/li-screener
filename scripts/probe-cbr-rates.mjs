const from = new Date()
from.setFullYear(from.getFullYear() - 2)
const body = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <KeyRateXML xmlns="http://web.cbr.ru/">
      <fromDate>${from.toISOString()}</fromDate>
      <ToDate>${new Date().toISOString()}</ToDate>
    </KeyRateXML>
  </soap:Body>
</soap:Envelope>`
const res = await fetch('https://www.cbr.ru/DailyInfoWebServ/DailyInfo.asmx', {
  method: 'POST',
  headers: {
    'Content-Type': 'text/xml; charset=utf-8',
    SOAPAction: 'http://web.cbr.ru/KeyRateXML',
  },
  body,
})
const t = await res.text()
const pairs = [...t.matchAll(/<DT>([^<]+)<\/DT>\s*<Rate>([^<]+)<\/Rate>/gi)].map((x) => [
  x[1],
  x[2],
])
console.log('sample', pairs.slice(0, 8))
console.log('count', pairs.length)
console.log('last', pairs.slice(-3))
