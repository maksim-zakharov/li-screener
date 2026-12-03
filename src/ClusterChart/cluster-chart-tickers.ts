/**
 * Узкие хелперы тикеров MOEX для панели OI кластерного графика
 * (паритет с smartmoney-client `api/utils/tickers.ts`).
 */

/** Фьючерс с экспирацией: `SI-3.27`, `GOLD-12.26`. */
export function isFuturesTicker(ticker: string): boolean {
  return /^[A-Za-z0-9]+-\d{1,2}\.\d{2}$/.test(ticker.trim());
}

/** Календарный спред FORTS: `SI-3.26-6.26`. */
export function isMoexCalendarSpreadTicker(ticker: string): boolean {
  const t = ticker.trim().replace(/^MOEX:/i, '');
  if (!t || t.includes('/') || t.includes(':')) return false;
  return /^[A-Za-z0-9]+-\d{1,2}\.\d{2}-\d{1,2}\.\d{2}$/.test(t);
}

/** Именованные вечные MOEX (не *RUBF). */
const MOEX_NAMED_PERPETUAL_TICKERS = new Set([
  'IMOEXF',
  'RGBIF',
  'QQQF',
  'SP500F',
  'SBERF',
  'GAZPF',
  'AMDF',
  'TSLAF',
  'APPF',
  'SNDKF',
  'COHRF',
  'NBISF',
  'HOODF',
  'AMZNF',
  'NFLXF',
  'LITEF',
  'COINF',
  'CVNAF',
  'CRWDF',
  'DASHF',
  'PANWF',
  'SMCIF',
  'UBERF',
  'BSXF',
  'CMGF',
  'LULUF',
  'BTCUSDF',
  'ETHUSDF',
  'SOLUSDF',
  'XRPUSDF',
  'TRXUSDF',
]);

function normalizeMoexBareTicker(ticker: string): string {
  let t = ticker.trim();
  if (!t) return '';
  if (t.toLowerCase().endsWith('_fund')) {
    t = t.slice(0, -5).trim();
  }
  return t.replace(/^MOEX:/i, '').trim().toUpperCase();
}

/** Вечный *RUBF. */
export function isMoexRubfTicker(ticker: string): boolean {
  const t = normalizeMoexBareTicker(ticker);
  if (!t || t.includes('/') || t.includes(':')) return false;
  return /RUBF$/i.test(t);
}

/** Именованный вечный (SBERF, IMOEXF, …). */
export function isMoexNamedPerpetualTicker(ticker: string): boolean {
  const t = normalizeMoexBareTicker(ticker);
  if (!t || t.includes('/') || t.includes(':')) return false;
  return MOEX_NAMED_PERPETUAL_TICKERS.has(t);
}

/** Вечный с OI: *RUBF или именованный перп. */
export function isMoexPerpetualForOpenInterest(ticker: string): boolean {
  return isMoexRubfTicker(ticker) || isMoexNamedPerpetualTicker(ticker);
}
