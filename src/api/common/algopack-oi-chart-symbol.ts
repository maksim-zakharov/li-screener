/** Тикеры с AlgoGoPack / MOEX FUTOI OI. */
const OI_ROOTS = new Set([
  'SI',
  'EU',
  'CNY',
  'GOLD',
  'SILV',
  'BR',
  'NG',
  'RTS',
  'MIX',
  'MXI',
  'ED',
  'GLDRUBF',
])

/**
 * Тикер поддерживает open interest (дат. фьючерс или *RUBF).
 */
export function chartTickerSupportsOpenInterest(symbol: string | undefined | null): boolean {
  const s = String(symbol ?? '').trim().toUpperCase()
  if (!s) return false
  if (s.endsWith('RUBF') || s === 'GLDRUBF' || s === 'IMOEXF' || s === 'CNYRUBF' || s === 'USDRUBF' || s === 'EURRUBF') {
    return true
  }
  const m = s.match(/^([A-Z]+)-\d{1,2}\.\d{2}$/)
  if (m && OI_ROOTS.has(m[1])) return true
  return OI_ROOTS.has(s)
}
