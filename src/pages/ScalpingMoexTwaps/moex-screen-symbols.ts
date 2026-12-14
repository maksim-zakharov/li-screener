// @ts-nocheck
/**
 * Always-on тикеры alor-server (screensymbols) — паритет с golang-alor-server.
 * Страница /scalping-moex-twaps и оверлеи графика опираются на эти списки.
 */

/** Валютные тикеры TWAP/sizes. */
export const MOEX_SCREEN_CURRENCY_TWAP = [
  'CNYRUB_TOM',
  'CNY000000TOD',
  'CNY-12.26',
  'CNY-3.27',
  'CNYRUBF',
  'SI-12.26',
  'SI-3.27',
  'USDRUBF',
] as const;

/** Металлы / евро. */
export const MOEX_SCREEN_METALS_FX = ['GOLD-12.26', 'GLDRUBF', 'EURRUBF', 'Eu-12.26'] as const;

/** Акции IMOEX. */
export const MOEX_SCREEN_IMOEX_STOCKS = [
  'AFKS',
  'AFLT',
  'ALRS',
  'BSPB',
  'CBOM',
  'CHMF',
  'CNRU',
  'DOMRF',
  'ENPG',
  'FLOT',
  'GAZP',
  'GMKN',
  'HEAD',
  'IRAO',
  'LKOH',
  'MAGN',
  'MDMG',
  'MOEX',
  'MTSS',
  'NLMK',
  'NVTK',
  'OZON',
  'PHOR',
  'PLZL',
  'POSI',
  'RAGR',
  'RENI',
  'ROSN',
  'RTKM',
  'RUAL',
  'SBER',
  'SBERP',
  'SNGS',
  'SNGSP',
  'SVCB',
  'T',
  'TATN',
  'TATNP',
  'TRNFP',
  'UGLD',
  'VKCO',
  'VTBR',
  'X5',
  'YDEX',
] as const;

/** Квартальные фьючерсы 12.26 на IMOEX. */
export const MOEX_SCREEN_IMOEX_FUTURES_DEC26 = [
  'AFKS-12.26',
  'AFLT-12.26',
  'ALRS-12.26',
  'BSPB-12.26',
  'CBOM-12.26',
  'CHMFM-12.26',
  'DOMRF-12.26',
  'ENPG-12.26',
  'FLOT-12.26',
  'GAZR-12.26',
  'GMKN-12.26',
  'HEAD-12.26',
  'IRAO-12.26',
  'LKOH-12.26',
  'MAGN-12.26',
  'MDMG-12.26',
  'MOEX-12.26',
  'MTSI-12.26',
  'NLMK-12.26',
  'NOTKM-12.26',
  'OZON-12.26',
  'PHOR-12.26',
  'PLZLM-12.26',
  'POSI-12.26',
  'RAGR-12.26',
  'RENI-12.26',
  'ROSN-12.26',
  'RTKM-12.26',
  'RUAL-12.26',
  'SBRF-12.26',
  'SBPR-12.26',
  'SNGR-12.26',
  'SNGP-12.26',
  'SVCB-12.26',
  'T-12.26',
  'TATN-12.26',
  'TATP-12.26',
  'TRNF-12.26',
  'VKCO-12.26',
  'VTBR-12.26',
  'X5-12.26',
  'YDEX-12.26',
] as const;

/** Вечные фьючерсы. */
export const MOEX_SCREEN_EQUITY_PERPS = ['SBERF', 'GAZPF'] as const;

/** Базовые валютные ice (фьючерсы / перпы + спот CNYRUB_TOM). */
export const MOEX_SCREEN_ICE_CURRENCY = [
  'SI-12.26',
  'CNY-12.26',
  'CNYRUBF',
  'CNYRUB_TOM',
  'USDRUBF',
] as const;

/**
 * Склеивает списки без дублей, сохраняя порядок.
 */
function concatUnique(parts: readonly (readonly string[])[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    for (const symbol of part) {
      if (!symbol || seen.has(symbol)) continue;
      seen.add(symbol);
      out.push(symbol);
    }
  }
  return out;
}

/** Полный список TWAP/sizes (как screensymbols.TwapSymbols). */
export const MOEX_SCREEN_TWAP_SYMBOLS: readonly string[] = concatUnique([
  MOEX_SCREEN_CURRENCY_TWAP,
  MOEX_SCREEN_METALS_FX,
  MOEX_SCREEN_IMOEX_STOCKS,
  MOEX_SCREEN_IMOEX_FUTURES_DEC26,
  MOEX_SCREEN_EQUITY_PERPS,
]);

/** Полный список ice (как screensymbols.IceSymbols). */
export const MOEX_SCREEN_ICE_SYMBOLS: readonly string[] = concatUnique([
  MOEX_SCREEN_ICE_CURRENCY,
  MOEX_SCREEN_METALS_FX,
  MOEX_SCREEN_IMOEX_STOCKS,
  MOEX_SCREEN_IMOEX_FUTURES_DEC26,
  MOEX_SCREEN_EQUITY_PERPS,
]);

/**
 * Объединяет известный список с тикерами из live-данных сервера.
 */
export function mergeMoexScreenSymbols(
  known: readonly string[],
  ...extraLists: readonly (readonly { symbol?: string }[])[]
): string[] {
  const out = [...known];
  const seen = new Set(known);
  for (const list of extraLists) {
    for (const row of list) {
      const symbol = String(row.symbol ?? '').trim();
      if (!symbol || seen.has(symbol)) continue;
      seen.add(symbol);
      out.push(symbol);
    }
  }
  return out;
}
