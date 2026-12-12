// @ts-nocheck
import i18n from '../../i18n/i18n';
import {
  BACKTESTING_CNY_RUB_RATE,
  BACKTESTING_ED_EUR_RUB_RATE,
  BACKTESTING_EUR_RUB_RATE,
  BACKTESTING_EUR_USD_RATE,
  BACKTESTING_UCNY_CNY_RUB_RATE,
  BACKTESTING_XP_PNL_USD_RUB_RATE,
  isBacktestingRubQuotedForexLeg,
  isBacktestingTwelveDataLeg,
  isBacktestingTwelveDataUsdRubLeg,
  isBacktestingCifraUsdtRubLeg,
  isBacktestingAlfaForexUsdRubLeg,
  isBacktestingAlfaForexCnyRubLeg,
  isBacktestingBcsForexUsdRubLeg,
  isBacktestingBcsForexCnyRubLeg,
  isBacktestingAlfaForexLeg,
  isBacktestingBcsForexLeg,
  isBacktestingVantageLeg,
  isBacktestingFxproMetalSpotLeg,
  getBacktestingFxproMetalSpotBare,
  isBacktestingFxproEnergySpotLeg,
  getBacktestingLegAmountKey,
} from './backtesting-config';
import { calcForexDailyCarryUsd } from './backtesting-forex-carry';
import { calcMoexDailyRepoCosts } from './backtesting-moex-repo';
import { calcMoexCommissionRub, calcMoexEquityShareCommissionRub } from './backtesting-moex-commission';
import {
  isFuturesTicker,
  isMoexNamedPerpetualTicker,
  isMoexPreferredShareTicker,
  isMoexRubfTicker,
} from '@/api/utils/tickers';
import { normalizeHyperliquidFuturesSymbol } from '@/api/common/cex/hyperliquid/hyperliquid.service';
import {
  calcBacktestingLegSpreadSlippagePerSide,
  getBacktestingLegBidAskSpread,
  BACKTESTING_FOREX_BID_ASK_REFERENCE_MID,
} from './backtesting-leg-bid-ask';
import type { BacktestingLiveLegNotionals } from './backtesting-live-leg-notionals';

export type { BacktestingLiveLegNotionals } from './backtesting-live-leg-notionals';

/** Валюта нотионала контракта (до пересчёта) */
export type BacktestingLegNotionalCurrency = 'USD' | 'EUR' | 'CNY';

/** Валюта отображения объёма, ПС и маржи */
export type BacktestingLegDisplayCurrency = 'USD' | 'RUB';

/** Объём, покупательская способность и маржа по ноге */
export interface BacktestingLegPositionMetrics {
  /** Объём (нотионал) */
  volume: number;
  /**
   * Покупательская способность (ПС).
   * Фьючи: контракты × ГО ISS; акции TQBR: ПС = объём (нотионал); форекс / без ГО — null.
   */
  buyingPower: number | null;
  /**
   * Маржа = ПС ÷ плечо пропа.
   * Акции: объём = ПС = маржа × плечо → маржа = объём ÷ плечо. Без ПС — 0.
   */
  margin: number;
  /** Биржевое ГО ISS на 1 контракт, ₽ (только MOEX-фьючи с live ГО) */
  initialMarginPerContract: number | null;
  /** Плечо биржи: объём/контракт ÷ ГО; без ГО — null; форекс 1:100 */
  exchangeLeverage: number | null;
  /** Перенос на покупку (Forex swap) или РЕПО (MOEX) за 1 ночь */
  carryLong: number | null;
  /** Перенос на продажу (Forex swap) или РЕПО (MOEX) за 1 ночь */
  carryShort: number | null;
  /** Bid-ask спред (ask − bid) в пунктах цены */
  bidAskSpread: number | null;
  /** Проскальзывание маркета на одну сделку */
  spreadSlippagePerSide: number | null;
  /** Комиссия на одну сделку: MOEX 0,01% × ПС, Forex — 0 */
  commission: number;
  /** Валюта отображения */
  currency: BacktestingLegDisplayCurrency;
}

/** Спецификация нотионала одного контракта */
export interface BacktestingLegNotionalSpec {
  /** Размер нотионала */
  amount: number;
  /** Валюта нотионала */
  currency: BacktestingLegNotionalCurrency;
}

/** Плечо форекс _xp (1:100), маржа = объём ÷ 100 */
export const BACKTESTING_FOREX_CNH_LEVERAGE = 100;

/** Плечо пропа по умолчанию (маржа = ПС ÷ плечо) */
export const BACKTESTING_PROP_LEVERAGE_DEFAULT = 10;

/** Мин. плечо пропа */
export const BACKTESTING_PROP_LEVERAGE_MIN = 1;

/** Макс. плечо пропа */
export const BACKTESTING_PROP_LEVERAGE_MAX = 50;

/** @deprecated используйте BACKTESTING_PROP_LEVERAGE_DEFAULT */
export const BACKTESTING_MARGIN_DIVISOR = BACKTESTING_PROP_LEVERAGE_DEFAULT;

/** Нормализует плечо пропа в допустимый диапазон */
export function normalizeBacktestingPropLeverage(value: number): number {
  if (!Number.isFinite(value)) {
    return BACKTESTING_PROP_LEVERAGE_DEFAULT;
  }
  const rounded = Math.round(value);
  return Math.min(BACKTESTING_PROP_LEVERAGE_MAX, Math.max(BACKTESTING_PROP_LEVERAGE_MIN, rounded));
}

/** Нотионал 1 лота USDCNH_xp в USD */
export const BACKTESTING_USDCNH_XP_LOT_NOTIONAL_USD = 100_000;

/** Нотионал 1 лота EURCNH_xp в EUR */
export const BACKTESTING_EURCNH_XP_LOT_NOTIONAL_EUR = 100_000;

/** Нотионал 1 контракта SI в USD (100 SI = 1 USDCNH_xp) */
export const BACKTESTING_SI_NOTIONAL_USD = 1_000;

/** Нотионал 1 контракта EU в EUR */
export const BACKTESTING_EU_NOTIONAL_EUR = 1_000;

/** Нотионал 1 контракта CNY / UCNY в CNY */
export const BACKTESTING_CNY_NOTIONAL_CNY = 1_000;

/** Нотионал 1 контракта GOLD в USD (1 oz ≈ цена унции) */
export const BACKTESTING_GOLD_NOTIONAL_USD = 4_062;

/** Нотионал 1 контракта SILV в USD (10 oz) */
export const BACKTESTING_SILV_NOTIONAL_USD = 350;

/** Нотионал 1 контракта PLT в USD (1 oz) */
export const BACKTESTING_PLT_NOTIONAL_USD = 1_000;

/** Нотионал 1 контракта PLD в USD (1 oz) */
export const BACKTESTING_PLD_NOTIONAL_USD = 1_500;

/** Нотионал 1 контракта MOEX BR в USD (~10 баррелей × ~$70) */
export const BACKTESTING_BR_NOTIONAL_USD = 700;

/** Нотионал 1 контракта MOEX NG в USD */
export const BACKTESTING_NG_NOTIONAL_USD = 100;

/** Нотионал 1 контракта MOEX BTC / BTCUSDF в USD (≈ 0.001 BTC) */
export const BACKTESTING_BTC_NOTIONAL_USD = 100;

/** Нотионал 1 контракта MOEX ETH / ETHUSDF в USD (≈ 0.01 ETH) */
export const BACKTESTING_ETH_NOTIONAL_USD = 35;

/** Нотионал 1 лота BRNUSD_xp / BRENT в USD */
export const BACKTESTING_BRNUSD_XP_LOT_NOTIONAL_USD = 100_000;

/** Нотионал 1 лота NGCUSD_xp в USD */
export const BACKTESTING_NGCUSD_XP_LOT_NOTIONAL_USD = 100_000;

/** Нотионал 1 лота XAUUSD_xp в USD (100 oz) */
export const BACKTESTING_XAUUSD_XP_LOT_NOTIONAL_USD = 250_000;

/** Нотионал 1 лота XAGUSD_xp в USD (5000 oz) */
export const BACKTESTING_XAGUSD_XP_LOT_NOTIONAL_USD = 150_000;

/** Нотионал 1 лота XPTUSD_xp в USD (100 oz) */
export const BACKTESTING_XPTUSD_XP_LOT_NOTIONAL_USD = 100_000;

/** Нотионал 1 лота XPDUSD_xp в USD (100 oz) */
export const BACKTESTING_XPDUSD_XP_LOT_NOTIONAL_USD = 100_000;

/** Нотионал 1 лота EURUSD_xp в EUR */
export const BACKTESTING_EURUSD_XP_LOT_NOTIONAL_EUR = 100_000;

/** Нотионал 1 лота FXPRO USDRUB (межбанк, без `_xp`) в USD */
export const BACKTESTING_USDRUB_LOT_NOTIONAL_USD = 100_000;

/**
 * Нотионал 1 контракта MOEX COCOA в ₽ (~10 кг × ~470 ₽/кг).
 * В {@link getBacktestingNotionalRubRate} для COCOA курс = 1 (сумма уже в ₽).
 */
export const BACKTESTING_COCOA_NOTIONAL_RUB = 4_700;

/** Нотионал 1 лота FXPRO `#Cocoa_*` в USD (~1 лот `#Cocoa_U26`) */
export const BACKTESTING_COCOA_FXPRO_LOT_NOTIONAL_USD = 49_000;

/** Нотионал 1 контракта MOEX-акции в USD (1 акция) */
export const BACKTESTING_MOEX_STOCK_NOTIONAL_USD = 100;

/**
 * Акции TQBR в бэктесте (обычка/преф), не FORTS.
 * Лот RTKM/RTKMP/TATN/MTLR = 100 акций, SBER/SBERP = 10; префы — через isMoexPreferredShareTicker.
 */
const BACKTESTING_MOEX_EQUITY_SHARE_TICKERS = new Set([
  'RTKM',
  'RTKMP',
  'TATN',
  'TATNP',
  'SBER',
  'SBERP',
  'MTLR',
  'MTLRP',
  'BANE',
  'BANEP',
]);

/** true, если нога — акция TQBR (не фьючерс / *RUBF / перп) */
export function isBacktestingMoexEquityShareLeg(symbol: string): boolean {
  const bare = symbol.replace(/^MOEX:/i, '').trim().toUpperCase();
  if (!bare || bare.includes('/') || bare.includes(':') || bare.includes('-')) {
    return false;
  }
  if (BACKTESTING_MOEX_EQUITY_SHARE_TICKERS.has(bare)) {
    return true;
  }
  return isMoexPreferredShareTicker(bare);
}

/** Номинал 1 лота CEX USD-M (Binance / Bybit) в USD (по умолчанию) */
export const BACKTESTING_CEX_USDT_LOT_NOTIONAL_USD = 100;

/** @deprecated алиас {@link BACKTESTING_CEX_USDT_LOT_NOTIONAL_USD} */
export const BACKTESTING_BINANCE_LOT_NOTIONAL_USD = BACKTESTING_CEX_USDT_LOT_NOTIONAL_USD;

/** Номинал 1 контракта CEX oil (CL/BZ) в USD (~1 баррель) */
export const BACKTESTING_CEX_OIL_LOT_NOTIONAL_USD = 70;

/** @deprecated алиас {@link BACKTESTING_CEX_OIL_LOT_NOTIONAL_USD} */
export const BACKTESTING_BINANCE_OIL_LOT_NOTIONAL_USD = BACKTESTING_CEX_OIL_LOT_NOTIONAL_USD;

const BACKTESTING_CEX_USDT_LOT_NOTIONAL_USD_BY_SYMBOL: Record<string, number> = {
  'BINANCE:CLUSDT': BACKTESTING_CEX_OIL_LOT_NOTIONAL_USD,
  'BINANCE:BZUSDT': BACKTESTING_CEX_OIL_LOT_NOTIONAL_USD,
  'BYBIT:BZUSDT': BACKTESTING_CEX_OIL_LOT_NOTIONAL_USD,
  'ASTER:BZUSDT': BACKTESTING_CEX_OIL_LOT_NOTIONAL_USD,
  'HOTCOIN:BZUSDT': BACKTESTING_CEX_OIL_LOT_NOTIONAL_USD,
  /** Gate/OKX/BloFin oil: quanto/ctVal = 0.01 барреля */
  'GATEIO:BZ_USDT': BACKTESTING_CEX_OIL_LOT_NOTIONAL_USD * 0.01,
  'OKX:BZ-USDT-SWAP': BACKTESTING_CEX_OIL_LOT_NOTIONAL_USD * 0.01,
  'BLOFIN:BZ-USDT': BACKTESTING_CEX_OIL_LOT_NOTIONAL_USD * 0.01,
  /** Bybit linear: 0.001 BTC / 0.01 ETH на контракт */
  'BYBIT:BTCUSDT': BACKTESTING_BTC_NOTIONAL_USD,
  'BYBIT:ETHUSDT': BACKTESTING_ETH_NOTIONAL_USD,
  /**
   * XT forex-perp USDCNH: contractSize=1 base (1 USDCNH) ≈ цена в USDT (~6.7).
   * 100 SI ($100k) ≈ 15 000 контрактов XT.
   */
  'XT:USDCNH_USDT': 6.7,
  'XT:USDCNH': 6.7,
};

/** Номинал 1 лота Hyperliquid в USD (по умолчанию) */
export const BACKTESTING_HYPERLIQUID_LOT_NOTIONAL_USD = 100;

/** Номинал 1 лота Hyperliquid GOLD в USD (1 oz, отображается в UI в $) */
export const BACKTESTING_HYPERLIQUID_GOLD_LOT_NOTIONAL_USD = 4_062;

/** Номинал 1 лота Hyperliquid SILVER в USD (отображается в UI в $) */
export const BACKTESTING_HYPERLIQUID_SILVER_LOT_NOTIONAL_USD = 61.65;

/**
 * Граммов в тройской унции.
 * 31.1 × GLDRUBF (1 oz) = 1 лот HL GOLD; 31.1 × SLVRUBF = 1 лот HL SILVER.
 */
export const BACKTESTING_TROY_OUNCE_GRAMS = 31.1;

/** Унций в 1 лоте Hyperliquid GOLD / Vantage XAUUSD */
export const BACKTESTING_HL_GOLD_OUNCES_PER_LOT = 1;

/** Контрактов GLDRUBF на 1 лот HL GOLD (1 × 31.1 г) */
export const BACKTESTING_GLDRUBF_CONTRACTS_PER_HL_GOLD_LOT =
  BACKTESTING_TROY_OUNCE_GRAMS * BACKTESTING_HL_GOLD_OUNCES_PER_LOT;

/** Объём 31.1 контрактов GLDRUBF (1 лот HL GOLD / 1 oz) в ₽ */
export const BACKTESTING_GLDRUBF_HL_GOLD_LOT_VOLUME_RUB = 355_128;

/** Объём 1 контракта USDRUBF в ₽ */
export const BACKTESTING_USDRUBF_VOLUME_RUB = 85_410;

/** Объём 1 контракта SLVRUBF в ₽ */
export const BACKTESTING_SLVRUBF_VOLUME_RUB = 16_800;

/** Объём 1 контракта MIX (≈ ISS PREVSETTLE при minstep=stepprice), ₽ */
export const BACKTESTING_MIX_VOLUME_RUB_PER_CONTRACT = 250_250;

/** ГО 1 контракта MIX (ISS INITIALMARGIN), ₽ — fallback если live ISS ещё нет */
export const BACKTESTING_MIX_INITIAL_MARGIN_RUB = 27_373;

/** ГО 1 контракта IMOEXF (ISS INITIALMARGIN), ₽ */
export const BACKTESTING_IMOEXF_INITIAL_MARGIN_RUB = 2_519;

/** Переопределения номинала лота Hyperliquid по символу (статический fallback) */
const BACKTESTING_HYPERLIQUID_LOT_NOTIONAL_USD_BY_SYMBOL: Record<string, number> = {
  'HYPERLIQUID:xyz:GOLD': BACKTESTING_HYPERLIQUID_GOLD_LOT_NOTIONAL_USD,
  'HYPERLIQUID:xyz:SILVER': BACKTESTING_HYPERLIQUID_SILVER_LOT_NOTIONAL_USD,
};

/**
 * Живые номиналы 1 лота HL с биржи (`HYPERLIQUID:xyz:GOLD` → mark/mid).
 * Ставятся один раз при открытии `/backtesting-moex`.
 */
let hyperliquidLotNotionalOverrides: ReadonlyMap<string, number> | null = null;

/**
 * Задаёт live-номиналы лотов Hyperliquid (USD за 1 лот = цена с биржи).
 * `null` или пустой объект — сброс к статическим fallback.
 */
export function setBacktestingHyperliquidLotNotionalOverrides(
  notionalsBySymbol: Record<string, number> | null,
): void {
  if (notionalsBySymbol == null) {
    hyperliquidLotNotionalOverrides = null;
    return;
  }

  const entries = Object.entries(notionalsBySymbol).filter(
    ([symbol, value]) => Boolean(symbol.trim()) && Number.isFinite(value) && value > 0,
  );
  hyperliquidLotNotionalOverrides = entries.length > 0 ? new Map(entries) : null;
}

/**
 * Собирает карту `HYPERLIQUID:{coin}` → last/mark из ответа metaAndAssetCtxs.
 */
export function buildBacktestingHyperliquidLotNotionalsFromTickers(
  tickers: Array<{ symbol?: string; lastPrice?: number | string; last?: number | string }>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of tickers) {
    const raw = String(row.symbol ?? '').trim().replace(/^HYPERLIQUID:/i, '');
    if (!raw) {
      continue;
    }
    const coin = normalizeHyperliquidFuturesSymbol(raw);
    const rawPrice = row.lastPrice ?? row.last;
    const price = typeof rawPrice === 'number' ? rawPrice : Number.parseFloat(String(rawPrice ?? ''));
    if (!coin || !Number.isFinite(price) || price <= 0) {
      continue;
    }
    out[`HYPERLIQUID:${coin}`] = price;
  }
  return out;
}

/**
 * Выбирает номиналы для нужных HL-ног (ключ = исходный символ пары).
 * Учитывает алиасы `xyz:GOLD` / `GOLD` / `HYPERLIQUID:xyz:GOLD`.
 */
export function pickBacktestingHyperliquidLotNotionalsForSymbols(
  tickers: Array<{ symbol?: string; lastPrice?: number | string; last?: number | string }>,
  symbols: readonly string[],
): Record<string, number> {
  const all = buildBacktestingHyperliquidLotNotionalsFromTickers(tickers);
  if (symbols.length === 0 || Object.keys(all).length === 0) {
    return {};
  }

  const priceByAlias = new Map<string, number>();
  for (const [key, value] of Object.entries(all)) {
    if (!Number.isFinite(value) || value <= 0) {
      continue;
    }
    const coin = key.replace(/^HYPERLIQUID:/i, '');
    const bare = coin.includes(':') ? coin.slice(coin.indexOf(':') + 1) : coin;
    for (const alias of [key, coin, bare, `HYPERLIQUID:${bare}`, `xyz:${bare}`, `HYPERLIQUID:xyz:${bare}`]) {
      const normalized = alias.trim();
      if (!normalized) {
        continue;
      }
      priceByAlias.set(normalized, value);
      priceByAlias.set(normalized.toLowerCase(), value);
    }
  }

  const out: Record<string, number> = {};
  for (const symbol of symbols) {
    const key = symbol.trim();
    if (!key) {
      continue;
    }
    const coin = normalizeHyperliquidFuturesSymbol(key.replace(/^HYPERLIQUID:/i, ''));
    const bare = coin.includes(':') ? coin.slice(coin.indexOf(':') + 1) : coin;
    const candidates = [key, `HYPERLIQUID:${coin}`, coin, bare, `HYPERLIQUID:${bare}`, `xyz:${bare}`, `HYPERLIQUID:xyz:${bare}`];
    for (const candidate of candidates) {
      const price = priceByAlias.get(candidate) ?? priceByAlias.get(candidate.toLowerCase());
      if (price != null && price > 0) {
        out[key] = price;
        break;
      }
    }
  }
  return out;
}

/**
 * Номинал 1 лота Hyperliquid в USD.
 * @param live — если передан объект (даже пустой), только API-карта, без хардкода;
 *   без `live` — module override / хардкод (офлайн-тесты и движок без live).
 */
export function getBacktestingHyperliquidLotNotionalUsd(
  symbol: string,
  live?: BacktestingLiveLegNotionals | null,
): number | null {
  const key = symbol.trim();
  const fromMap = live?.hyperliquidUsdBySymbol?.[key];
  if (fromMap != null && Number.isFinite(fromMap) && fromMap > 0) {
    return fromMap;
  }
  /** Live-режим: только биржа, без хардкода и module override */
  if (live != null) {
    return null;
  }
  const fromModule = hyperliquidLotNotionalOverrides?.get(key);
  if (fromModule != null && fromModule > 0) {
    return fromModule;
  }
  return BACKTESTING_HYPERLIQUID_LOT_NOTIONAL_USD_BY_SYMBOL[key] ?? BACKTESTING_HYPERLIQUID_LOT_NOTIONAL_USD;
}

/** Live-объём 1 контракта MOEX в ₽ (ключ символа или amountKey шаблона) */
export function resolveBacktestingLiveMoexVolumeRub(
  symbol: string,
  live: BacktestingLiveLegNotionals | null | undefined,
): number | null {
  const map = live?.moexVolumeRubBySymbol;
  if (map == null) {
    return null;
  }
  const key = symbol.trim();
  const direct = map[key];
  if (direct != null && Number.isFinite(direct) && direct > 0) {
    return direct;
  }
  const amountKey = getBacktestingLegAmountKey(key);
  if (amountKey !== key) {
    const byAmountKey = map[amountKey];
    if (byAmountKey != null && Number.isFinite(byAmountKey) && byAmountKey > 0) {
      return byAmountKey;
    }
  }
  return null;
}

/** Есть ли live-нотионал для HL/MOEX (без хардкода) */
export function hasBacktestingLiveLegNotional(symbol: string, live: BacktestingLiveLegNotionals): boolean {
  if (isBacktestingHyperliquidLeg(symbol)) {
    const value = live.hyperliquidUsdBySymbol?.[symbol.trim()];
    return value != null && Number.isFinite(value) && value > 0;
  }
  if (isBacktestingMoexLeg(symbol)) {
    return resolveBacktestingLiveMoexVolumeRub(symbol, live) != null;
  }
  return true;
}

/**
 * Примерный нотионал SI в ₽ на 1 контракт (для тестов / справочно).
 * ПС в проде только из ГО ISS.
 */
export const BACKTESTING_SI_VOLUME_RUB_PER_CONTRACT =
  BACKTESTING_SI_NOTIONAL_USD * BACKTESTING_XP_PNL_USD_RUB_RATE;

/** Forex CNH: XPBEE `*_xp`, FXPRO `USDCNH` / `FXPRO:USDCNH`, EURCNH */
export function isBacktestingForexCnhLeg(symbol: string): boolean {
  const bare = symbol
    .trim()
    .toUpperCase()
    .replace(/^FXPRO:/, '')
    .replace(/^FOREX:/, '');
  if (bare === 'USDCNH' || bare === 'EURCNH') {
    return true;
  }
  return symbol.endsWith('_xp') && symbol.toUpperCase().includes('CNH');
}

/** Любая Forex-нога cTrader (`*_xp`, FXPRO `#Cocoa_*` / USDRUB / USDCNH) / Twelve Data / Cifra / AlfaForex / BCS / Vantage или CEX USD (Hyperliquid / Binance / Bybit) */
export function isBacktestingForexLeg(symbol: string): boolean {
  const trimmed = symbol.trim();
  return (
    trimmed.endsWith('_xp') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('HYPERLIQUID:') ||
    trimmed.toUpperCase().startsWith('XT:') ||
    isBacktestingCexUsdtLeg(trimmed) ||
    isBacktestingForexCnhLeg(trimmed) ||
    isBacktestingTwelveDataLeg(trimmed) ||
    isBacktestingCifraUsdtRubLeg(trimmed) ||
    isBacktestingAlfaForexLeg(trimmed) ||
    isBacktestingBcsForexLeg(trimmed) ||
    isBacktestingVantageLeg(trimmed) ||
    isBacktestingFxproMetalSpotLeg(trimmed) ||
    isBacktestingFxproEnergySpotLeg(trimmed) ||
    isBacktestingRubQuotedForexLeg(trimmed)
  );
}

/** Нога Binance (`BINANCE:CLUSDT`, …) */
export function isBacktestingBinanceLeg(symbol: string): boolean {
  return symbol.trim().toUpperCase().startsWith('BINANCE:');
}

/** Нога Bybit (`BYBIT:BZUSDT`, …) */
export function isBacktestingBybitLeg(symbol: string): boolean {
  return symbol.trim().toUpperCase().startsWith('BYBIT:');
}

/** Нога Aster (`ASTER:BZUSDT`, …) */
export function isBacktestingAsterLeg(symbol: string): boolean {
  return symbol.trim().toUpperCase().startsWith('ASTER:');
}

/** Нога Hotcoin (`HOTCOIN:BZUSDT`, …) */
export function isBacktestingHotcoinLeg(symbol: string): boolean {
  return symbol.trim().toUpperCase().startsWith('HOTCOIN:');
}

/** Нога XT futures (`XT:USDCNH_USDT`, …) */
export function isBacktestingXtLeg(symbol: string): boolean {
  return symbol.trim().toUpperCase().startsWith('XT:');
}

/** Нога Gate futures (`GATEIO:BZ_USDT`, …) */
export function isBacktestingGateLeg(symbol: string): boolean {
  const upper = symbol.trim().toUpperCase();
  return upper.startsWith('GATEIO:') || upper.startsWith('GATE:');
}

/** Нога OKX (`OKX:BZ-USDT-SWAP`, …) */
export function isBacktestingOkxLeg(symbol: string): boolean {
  return symbol.trim().toUpperCase().startsWith('OKX:');
}

/** Нога BloFin (`BLOFIN:BZ-USDT`, …) */
export function isBacktestingBlofinLeg(symbol: string): boolean {
  return symbol.trim().toUpperCase().startsWith('BLOFIN:');
}

/** CEX USD-M нога (Binance / Bybit / Aster / Hotcoin / Gate / OKX / BloFin / XT) */
export function isBacktestingCexUsdtLeg(symbol: string): boolean {
  return (
    isBacktestingBinanceLeg(symbol) ||
    isBacktestingBybitLeg(symbol) ||
    isBacktestingAsterLeg(symbol) ||
    isBacktestingHotcoinLeg(symbol) ||
    isBacktestingGateLeg(symbol) ||
    isBacktestingOkxLeg(symbol) ||
    isBacktestingBlofinLeg(symbol) ||
    isBacktestingXtLeg(symbol)
  );
}

/** Номинал 1 лота/контракта CEX USD-M в USD */
export function getBacktestingCexUsdtLotNotionalUsd(symbol: string): number {
  const key = symbol.trim().toUpperCase();
  return BACKTESTING_CEX_USDT_LOT_NOTIONAL_USD_BY_SYMBOL[key] ?? BACKTESTING_CEX_USDT_LOT_NOTIONAL_USD;
}

/** @deprecated алиас {@link getBacktestingCexUsdtLotNotionalUsd} */
export function getBacktestingBinanceLotNotionalUsd(symbol: string): number {
  return getBacktestingCexUsdtLotNotionalUsd(symbol);
}

/** FXPRO CFD/фьючерс какао (`#Cocoa_U26`) */
export function isBacktestingFxproCocoaLeg(symbol: string): boolean {
  return /^#Cocoa_/i.test(symbol.trim());
}

/** Нога Hyperliquid (GOLD/SILVER — объём в $; остальные — в ₽, как у MOEX USD-ног) */
export function isBacktestingHyperliquidLeg(symbol: string): boolean {
  return symbol.startsWith('HYPERLIQUID:');
}

/** Hyperliquid GOLD: объём позиции в UI и в движке — в USD */
export function isBacktestingHyperliquidGoldLeg(symbol: string): boolean {
  return symbol.trim() === 'HYPERLIQUID:xyz:GOLD';
}

/** Hyperliquid SILVER: объём позиции в UI и в движке — в USD */
export function isBacktestingHyperliquidSilverLeg(symbol: string): boolean {
  return symbol.trim() === 'HYPERLIQUID:xyz:SILVER';
}

/** Hyperliquid-металл с объёмом в USD (GOLD / SILVER) */
export function isBacktestingHyperliquidUsdVolumeLeg(symbol: string): boolean {
  return isBacktestingHyperliquidGoldLeg(symbol) || isBacktestingHyperliquidSilverLeg(symbol);
}

/** Объём одного лота Hyperliquid в ₽ (для ног с отображением в ₽) */
export function getBacktestingLegHyperliquidVolumeRubPerLot(
  symbol: string,
  live?: BacktestingLiveLegNotionals | null,
): number | null {
  if (!isBacktestingHyperliquidLeg(symbol) || isBacktestingHyperliquidUsdVolumeLeg(symbol)) {
    return null;
  }

  const lotUsd = getBacktestingHyperliquidLotNotionalUsd(symbol, live);
  if (lotUsd == null) {
    return null;
  }
  return lotUsd * BACKTESTING_XP_PNL_USD_RUB_RATE;
}

/** EURCNH_xp — нотионал в EUR, отображение в USD */
export function isBacktestingEurCnhForexLeg(symbol: string): boolean {
  return symbol.includes('EURCNH');
}

/** EURUSD_xp — нотионал в EUR, отображение в USD */
export function isBacktestingEurUsdForexLeg(symbol: string): boolean {
  return symbol.includes('EURUSD');
}

/** Курс нотионала → ₽ с учётом базы контракта (ED ≠ EU, UCNY ≠ CNY) */
function getBacktestingNotionalRubRate(symbol: string, currency: BacktestingLegNotionalCurrency): number {
  const base = symbol.split('-')[0] ?? symbol;

  /** MOEX COCOA / индексные MIX·IMOEXF: нотионал уже в ₽ */
  if (base === 'COCOA' || base === 'MIX' || base === 'IMOEXF') {
    return 1;
  }

  if (currency === 'EUR') {
    if (base === 'ED') {
      return BACKTESTING_ED_EUR_RUB_RATE;
    }
    return BACKTESTING_EUR_RUB_RATE;
  }
  if (currency === 'CNY') {
    if (base === 'UCNY') {
      return BACKTESTING_UCNY_CNY_RUB_RATE;
    }
    return BACKTESTING_CNY_RUB_RATE;
  }
  return BACKTESTING_XP_PNL_USD_RUB_RATE;
}

/** Нотионал одного контракта/лота */
export function getBacktestingLegNotionalPerContract(
  symbol: string,
  live?: BacktestingLiveLegNotionals | null,
): BacktestingLegNotionalSpec | null {
  if (symbol.startsWith('HYPERLIQUID:')) {
    const amount = getBacktestingHyperliquidLotNotionalUsd(symbol, live);
    if (amount == null) {
      return null;
    }
    return { amount, currency: 'USD' };
  }

  if (isBacktestingCexUsdtLeg(symbol)) {
    return { amount: getBacktestingCexUsdtLotNotionalUsd(symbol), currency: 'USD' };
  }

  if (isBacktestingEurCnhForexLeg(symbol) || isBacktestingEurUsdForexLeg(symbol)) {
    return {
      amount: isBacktestingEurUsdForexLeg(symbol) ? BACKTESTING_EURUSD_XP_LOT_NOTIONAL_EUR : BACKTESTING_EURCNH_XP_LOT_NOTIONAL_EUR,
      currency: 'EUR',
    };
  }

  if (isBacktestingForexLeg(symbol)) {
    if (
      isBacktestingCifraUsdtRubLeg(symbol) ||
      isBacktestingTwelveDataUsdRubLeg(symbol) ||
      isBacktestingAlfaForexUsdRubLeg(symbol) ||
      isBacktestingBcsForexUsdRubLeg(symbol)
    ) {
      /** USD/RUB и USDT/RUB: как FXPRO USDRUB, 1 лот = 100 000 USD */
      return { amount: BACKTESTING_USDRUB_LOT_NOTIONAL_USD, currency: 'USD' };
    }
    if (
      isBacktestingAlfaForexCnyRubLeg(symbol) ||
      isBacktestingBcsForexCnyRubLeg(symbol) ||
      (isBacktestingTwelveDataLeg(symbol) && isBacktestingRubQuotedForexLeg(symbol))
    ) {
      /** CNY/RUB: 1 лот = 1000 CNY, как лот MOEX CNYRUB_TOM */
      return { amount: BACKTESTING_CNY_NOTIONAL_CNY, currency: 'USD' };
    }
    if (isBacktestingRubQuotedForexLeg(symbol)) {
      return { amount: BACKTESTING_USDRUB_LOT_NOTIONAL_USD, currency: 'USD' };
    }
    if (isBacktestingFxproCocoaLeg(symbol)) {
      return { amount: BACKTESTING_COCOA_FXPRO_LOT_NOTIONAL_USD, currency: 'USD' };
    }
    if (isBacktestingVantageLeg(symbol) && symbol.toUpperCase().endsWith(':XAUUSD')) {
      /** 1 лот Vantage XAU ≈ 1 лот HL GOLD */
      const amount = getBacktestingHyperliquidLotNotionalUsd('HYPERLIQUID:xyz:GOLD', live);
      if (amount == null) {
        return null;
      }
      return { amount, currency: 'USD' };
    }
    if (isBacktestingVantageLeg(symbol) && symbol.toUpperCase().endsWith(':XAGUSD')) {
      /** 1 лот Vantage XAG ≈ 1 лот HL SILVER */
      const amount = getBacktestingHyperliquidLotNotionalUsd('HYPERLIQUID:xyz:SILVER', live);
      if (amount == null) {
        return null;
      }
      return { amount, currency: 'USD' };
    }
    if (getBacktestingFxproMetalSpotBare(symbol) === 'XAUUSD') {
      /** 1 лот FXPRO XAUUSD ≈ 1 лот HL GOLD */
      const amount = getBacktestingHyperliquidLotNotionalUsd('HYPERLIQUID:xyz:GOLD', live);
      if (amount == null) {
        return null;
      }
      return { amount, currency: 'USD' };
    }
    if (getBacktestingFxproMetalSpotBare(symbol) === 'XAGUSD') {
      /** 1 лот FXPRO XAGUSD ≈ 1 лот HL SILVER */
      const amount = getBacktestingHyperliquidLotNotionalUsd('HYPERLIQUID:xyz:SILVER', live);
      if (amount == null) {
        return null;
      }
      return { amount, currency: 'USD' };
    }
    if (symbol.includes('XAUEUR')) {
      /** 1 лот XAUEUR_xp ≈ 1 лот XAUUSD_xp по металлу (объём в $ для движка) */
      return { amount: BACKTESTING_XAUUSD_XP_LOT_NOTIONAL_USD, currency: 'USD' };
    }
    if (symbol.includes('XAGEUR')) {
      /** 1 лот XAGEUR_xp ≈ 1 лот XAGUSD_xp по металлу */
      return { amount: BACKTESTING_XAGUSD_XP_LOT_NOTIONAL_USD, currency: 'USD' };
    }
    if (symbol.includes('XAUUSD')) {
      return { amount: BACKTESTING_XAUUSD_XP_LOT_NOTIONAL_USD, currency: 'USD' };
    }
    if (symbol.includes('XAGUSD')) {
      return { amount: BACKTESTING_XAGUSD_XP_LOT_NOTIONAL_USD, currency: 'USD' };
    }
    if (symbol.includes('XPTUSD')) {
      return { amount: BACKTESTING_XPTUSD_XP_LOT_NOTIONAL_USD, currency: 'USD' };
    }
    if (symbol.includes('XPDUSD')) {
      return { amount: BACKTESTING_XPDUSD_XP_LOT_NOTIONAL_USD, currency: 'USD' };
    }
    if (symbol.includes('BRNUSD') || symbol === 'BRENT') {
      return { amount: BACKTESTING_BRNUSD_XP_LOT_NOTIONAL_USD, currency: 'USD' };
    }
    if (symbol.includes('NGCUSD') || symbol.includes('NGUSD')) {
      return { amount: BACKTESTING_NGCUSD_XP_LOT_NOTIONAL_USD, currency: 'USD' };
    }
    if (isBacktestingForexCnhLeg(symbol)) {
      return { amount: BACKTESTING_USDCNH_XP_LOT_NOTIONAL_USD, currency: 'USD' };
    }
    return null;
  }

  const base = symbol.split('-')[0];

  if (base === 'COCOA') {
    return { amount: BACKTESTING_COCOA_NOTIONAL_RUB, currency: 'USD' };
  }

  if (base === 'SI') {
    return { amount: BACKTESTING_SI_NOTIONAL_USD, currency: 'USD' };
  }

  if (base === 'EU' || base === 'ED') {
    return { amount: BACKTESTING_EU_NOTIONAL_EUR, currency: 'EUR' };
  }

  if (base === 'CNY' || base === 'UCNY') {
    return { amount: BACKTESTING_CNY_NOTIONAL_CNY, currency: 'CNY' };
  }

  /** MIX: объём ≈ PREVSETTLE (ISS), ₽/контракт; live ISS/Alor перекрывает */
  if (base === 'MIX') {
    return { amount: BACKTESTING_MIX_VOLUME_RUB_PER_CONTRACT, currency: 'USD' };
  }

  if (base === 'GOLD') {
    return { amount: BACKTESTING_GOLD_NOTIONAL_USD, currency: 'USD' };
  }

  if (base === 'SILV') {
    return { amount: BACKTESTING_SILV_NOTIONAL_USD, currency: 'USD' };
  }

  if (base === 'PLT') {
    return { amount: BACKTESTING_PLT_NOTIONAL_USD, currency: 'USD' };
  }

  if (base === 'PLD') {
    return { amount: BACKTESTING_PLD_NOTIONAL_USD, currency: 'USD' };
  }

  if (base === 'BR') {
    return { amount: BACKTESTING_BR_NOTIONAL_USD, currency: 'USD' };
  }

  if (base === 'NG') {
    return { amount: BACKTESTING_NG_NOTIONAL_USD, currency: 'USD' };
  }

  if (base === 'BTC' || symbol === 'BTCUSDF') {
    return { amount: BACKTESTING_BTC_NOTIONAL_USD, currency: 'USD' };
  }

  if (base === 'ETH' || symbol === 'ETHUSDF') {
    return { amount: BACKTESTING_ETH_NOTIONAL_USD, currency: 'USD' };
  }

  if (base === 'ALIBABA' || base === 'GAZR' || base === 'SBRF') {
    return { amount: BACKTESTING_MOEX_STOCK_NOTIONAL_USD, currency: 'USD' };
  }

  if (isBacktestingMoexEquityShareLeg(symbol)) {
    /** TQBR RTKM/RTKMP и пр. — лот как у акционного фьюча (100 акций) */
    return { amount: BACKTESTING_MOEX_STOCK_NOTIONAL_USD, currency: 'USD' };
  }

  if (isMoexNamedPerpetualTicker(symbol)) {
    /** SBERF / GAZPF и др. именованные вечные — как акционный фьючерс */
    return { amount: BACKTESTING_MOEX_STOCK_NOTIONAL_USD, currency: 'USD' };
  }

  if (symbol === 'USDRUBF') {
    return {
      amount: BACKTESTING_USDRUBF_VOLUME_RUB / BACKTESTING_XP_PNL_USD_RUB_RATE,
      currency: 'USD',
    };
  }

  if (symbol === 'GLDRUBF' || symbol === 'GLDRUB_TOM') {
    /** 1 контракт = 1 г; 31.1 г (1 oz) → BACKTESTING_GLDRUBF_HL_GOLD_LOT_VOLUME_RUB */
    return {
      amount:
        BACKTESTING_GLDRUBF_HL_GOLD_LOT_VOLUME_RUB /
        BACKTESTING_GLDRUBF_CONTRACTS_PER_HL_GOLD_LOT /
        BACKTESTING_XP_PNL_USD_RUB_RATE,
      currency: 'USD',
    };
  }

  if (symbol === 'SLVRUBF') {
    /** 1 контракт = 1 г → BACKTESTING_SLVRUBF_VOLUME_RUB */
    return {
      amount: BACKTESTING_SLVRUBF_VOLUME_RUB / BACKTESTING_XP_PNL_USD_RUB_RATE,
      currency: 'USD',
    };
  }

  if (symbol === 'CNYRUBF') {
    return { amount: BACKTESTING_CNY_NOTIONAL_CNY, currency: 'CNY' };
  }

  if (symbol === 'CNYRUB_TOM' || symbol === 'CNYRUB_TOD' || symbol === 'CNY000000TOD') {
    return { amount: BACKTESTING_CNY_NOTIONAL_CNY, currency: 'CNY' };
  }

  if (symbol === 'EURRUBF') {
    return { amount: BACKTESTING_EU_NOTIONAL_EUR, currency: 'EUR' };
  }

  return null;
}

function calcForexVolumeUsd(contracts: number, notional: BacktestingLegNotionalSpec): number {
  const notionalTotal = contracts * notional.amount;
  if (notional.currency === 'EUR') {
    return notionalTotal * BACKTESTING_EUR_USD_RATE;
  }
  return notionalTotal;
}

function calcVolumeAndCurrency(
  symbol: string,
  contracts: number,
  notional: BacktestingLegNotionalSpec,
  live?: BacktestingLiveLegNotionals | null,
): { volume: number; currency: BacktestingLegDisplayCurrency } {
  if (isBacktestingHyperliquidLeg(symbol)) {
    if (isBacktestingHyperliquidUsdVolumeLeg(symbol)) {
      return { volume: contracts * notional.amount, currency: 'USD' };
    }
    return {
      volume: contracts * notional.amount * BACKTESTING_XP_PNL_USD_RUB_RATE,
      currency: 'RUB',
    };
  }

  if (isBacktestingForexLeg(symbol)) {
    return { volume: calcForexVolumeUsd(contracts, notional), currency: 'USD' };
  }

  const moexLiveRub = resolveBacktestingLiveMoexVolumeRub(symbol, live);
  if (moexLiveRub != null) {
    return { volume: contracts * moexLiveRub, currency: 'RUB' };
  }

  /** Нет live-объёма по ноге (Alor/ISS) — статический нотионал, как у SI/CNY */
  return {
    volume: contracts * notional.amount * getBacktestingNotionalRubRate(symbol, notional.currency),
    currency: 'RUB',
  };
}

/** MOEX-нога (не Forex _xp) */
export function isBacktestingMoexLeg(symbol: string): boolean {
  return !isBacktestingForexLeg(symbol);
}

/**
 * MOEX-фьючерс (квартальный FORTS / *RUBF / именованный перп / шаблонная база).
 * Спот вроде CNYRUB_TOM — false.
 */
export function isBacktestingMoexFuturesLeg(symbol: string): boolean {
  if (!isBacktestingMoexLeg(symbol)) {
    return false;
  }
  const trimmed = symbol.replace(/^MOEX:/i, '').trim();
  if (!trimmed) {
    return false;
  }
  if (/_(TOM|TOD)$/i.test(trimmed)) {
    return false;
  }
  if (isBacktestingMoexEquityShareLeg(trimmed)) {
    return false;
  }
  if (isFuturesTicker(trimmed) || isMoexRubfTicker(trimmed) || isMoexNamedPerpetualTicker(trimmed)) {
    return true;
  }
  const base = getBacktestingLegAmountKey(trimmed);
  if (isMoexRubfTicker(base) || isMoexNamedPerpetualTicker(base)) {
    return true;
  }
  /** Шаблонная база FORTS без квартала (`SI`, `GOLD`, …) */
  return /^[A-Za-z][A-Za-z0-9]*$/.test(base);
}

/**
 * Статическое ГО FORTS (₽/контракт), если ISS live ещё не подтянулся.
 * MIX / IMOEXF — как объём у SI/CNY со static fallback.
 */
export function getBacktestingStaticMoexInitialMarginRub(symbol: string): number | null {
  const bare = symbol.replace(/^MOEX:/i, '').trim().toUpperCase();
  if (!bare) {
    return null;
  }
  const base = getBacktestingLegAmountKey(bare);
  const root = bare.split('-')[0] ?? bare;
  if (base === 'MIX' || root === 'MIX') {
    return BACKTESTING_MIX_INITIAL_MARGIN_RUB;
  }
  if (bare === 'IMOEXF' || base === 'IMOEXF' || root === 'IMOEXF') {
    return BACKTESTING_IMOEXF_INITIAL_MARGIN_RUB;
  }
  return null;
}

/** Биржевое ГО ISS (₽/контракт) из live-карты, иначе static для MIX/IMOEXF */
export function lookupBacktestingMoexInitialMarginRub(
  symbol: string,
  live?: BacktestingLiveLegNotionals | null,
): number | null {
  const map = live?.moexInitialMarginRubBySymbol;
  const bare = symbol.replace(/^MOEX:/i, '').trim();
  const candidates = [symbol, bare, getBacktestingLegAmountKey(bare)];
  if (map != null) {
    for (const key of candidates) {
      const value = map[key];
      if (value != null && Number.isFinite(value) && value > 0) {
        return value;
      }
    }
  }
  return getBacktestingStaticMoexInitialMarginRub(symbol);
}

/**
 * ПС MOEX:
 * - фьючи: контракты × ГО ISS (без ГО — 0);
 * - акции TQBR: ПС = объём (нотионал); маржа = ПС ÷ плечо = объём ÷ плечо.
 */
export function calcBacktestingMoexBuyingPowerRub(
  symbol: string,
  contracts: number,
  volumeRub: number,
  live?: BacktestingLiveLegNotionals | null,
  _propLeverage: number = BACKTESTING_PROP_LEVERAGE_DEFAULT,
): number {
  if (!Number.isFinite(contracts) || !(contracts > 0)) {
    return 0;
  }
  if (isBacktestingMoexEquityShareLeg(symbol)) {
    if (!Number.isFinite(volumeRub) || !(volumeRub > 0)) {
      return 0;
    }
    /** Объём = ПС; ПС = маржа × плечо */
    return volumeRub;
  }
  if (!isBacktestingMoexFuturesLeg(symbol)) {
    return 0;
  }
  const go = lookupBacktestingMoexInitialMarginRub(symbol, live);
  if (go == null || !(go > 0)) {
    return 0;
  }
  return contracts * go;
}

/**
 * Маржа = ПС ÷ плечо пропа.
 * Акции: при ПС = объём → маржа = объём ÷ плечо (та же формула, что у фьючей).
 */
export function calcBacktestingMoexMarginRub(buyingPowerRub: number, propLeverage: number): number {
  if (!Number.isFinite(buyingPowerRub) || buyingPowerRub <= 0) {
    return 0;
  }
  return buyingPowerRub / normalizeBacktestingPropLeverage(propLeverage);
}

/**
 * Плечо биржи по объёму и ГО: (объём / контракты) ÷ ГО.
 * Без ГО — null.
 */
export function calcBacktestingMoexExchangeLeverage(
  volumeRub: number,
  contracts: number,
  initialMarginPerContract: number | null,
): number | null {
  if (
    initialMarginPerContract == null ||
    !(initialMarginPerContract > 0) ||
    !(Number.isFinite(volumeRub) && volumeRub > 0) ||
    !(Number.isFinite(contracts) && contracts > 0)
  ) {
    return null;
  }
  const volumePerContract = volumeRub / contracts;
  if (!(volumePerContract > 0)) {
    return null;
  }
  return volumePerContract / initialMarginPerContract;
}

/** Перенос (Forex) или РЕПО (MOEX) за 1 ночь */
export function getBacktestingLegCarryCosts(
  symbol: string,
  contracts: number,
  live?: BacktestingLiveLegNotionals | null,
  propLeverage: number = BACKTESTING_PROP_LEVERAGE_DEFAULT,
): {
  /** Перенос на покупку / РЕПО */
  long: number | null;
  /** Перенос на продажу / РЕПО */
  short: number | null;
} {
  if (!Number.isFinite(contracts) || contracts <= 0) {
    return { long: null, short: null };
  }

  if (isBacktestingForexLeg(symbol)) {
    return calcForexDailyCarryUsd(symbol, contracts);
  }

  const notional = getBacktestingLegNotionalPerContract(symbol, live);
  if (notional == null) {
    return { long: null, short: null };
  }

  const { volume } = calcVolumeAndCurrency(symbol, contracts, notional, live);
  const leverage = normalizeBacktestingPropLeverage(propLeverage);
  /**
   * Акции TQBR: РЕПО от нотионала КЛ×КА×СА (= объём), без вычета депозита.
   * Фьючи: РЕПО от ПС = контракты × ГО.
   */
  const repoBase = isBacktestingMoexEquityShareLeg(symbol)
    ? volume
    : calcBacktestingMoexBuyingPowerRub(symbol, contracts, volume, live, leverage);
  if (!(repoBase > 0)) {
    return { long: null, short: null };
  }
  const repo = calcMoexDailyRepoCosts(repoBase);

  return { long: repo.long, short: repo.short };
}

/** Объём, ПС и маржа по количеству контрактов/лотов */
export function calcBacktestingLegPositionMetrics(
  symbol: string,
  contracts: number,
  live?: BacktestingLiveLegNotionals | null,
  propLeverage: number = BACKTESTING_PROP_LEVERAGE_DEFAULT,
): BacktestingLegPositionMetrics | null {
  if (!Number.isFinite(contracts) || contracts <= 0) {
    return null;
  }

  /**
   * Live-режим: HL без номинала — null.
   * MOEX без live-объёма по ноге (часто MIX при живом IMOEXF): static как SI/CNY, ГО ISS оставляем.
   */
  let liveForMetrics = live;
  if (live != null && !hasBacktestingLiveLegNotional(symbol, live)) {
    if (isBacktestingHyperliquidLeg(symbol)) {
      return null;
    }
    if (!isBacktestingMoexLeg(symbol)) {
      return null;
    }
    /** Частичный live: объём возьмём из static, ПС — из ISS в live */
    liveForMetrics = live;
  }

  const notional = getBacktestingLegNotionalPerContract(symbol, liveForMetrics);
  if (notional == null) {
    return null;
  }

  const { volume, currency } = calcVolumeAndCurrency(symbol, contracts, notional, liveForMetrics);
  if (!Number.isFinite(volume) || volume <= 0) {
    return null;
  }
  const carry = getBacktestingLegCarryCosts(symbol, contracts, liveForMetrics, propLeverage);
  const spread = getBacktestingLegBidAskSpread(symbol);
  const referenceMid = BACKTESTING_FOREX_BID_ASK_REFERENCE_MID[symbol];
  const slippagePerSide = spread != null ? calcBacktestingLegSpreadSlippagePerSide(symbol, referenceMid ?? 0, contracts, volume) : null;

  if (isBacktestingForexLeg(symbol)) {
    return {
      volume,
      buyingPower: null,
      margin: volume / BACKTESTING_FOREX_CNH_LEVERAGE,
      initialMarginPerContract: null,
      exchangeLeverage: BACKTESTING_FOREX_CNH_LEVERAGE,
      carryLong: carry.long,
      carryShort: carry.short,
      bidAskSpread: spread,
      spreadSlippagePerSide: slippagePerSide,
      commission: 0,
      currency,
    };
  }

  const isEquityShare = isBacktestingMoexEquityShareLeg(symbol);
  const isFutures = isBacktestingMoexFuturesLeg(symbol);
  const leverage = normalizeBacktestingPropLeverage(propLeverage);
  const goPerContract = isFutures ? lookupBacktestingMoexInitialMarginRub(symbol, liveForMetrics) : null;
  const buyingPowerRub = calcBacktestingMoexBuyingPowerRub(
    symbol,
    contracts,
    volume,
    liveForMetrics,
    leverage,
  );
  const buyingPower = buyingPowerRub > 0 ? buyingPowerRub : null;
  const margin =
    buyingPower != null && (isFutures || isEquityShare)
      ? calcBacktestingMoexMarginRub(buyingPower, leverage)
      : 0;
  /** Акции: маржа на лот = (объём ÷ плечо) ÷ лоты */
  const equityMarginPerLot =
    isEquityShare && margin > 0 && contracts > 0 ? margin / contracts : null;
  const exchangeLeverage = isEquityShare
    ? leverage
    : calcBacktestingMoexExchangeLeverage(volume, contracts, goPerContract);

  return {
    volume,
    buyingPower,
    margin,
    initialMarginPerContract: goPerContract ?? equityMarginPerLot,
    exchangeLeverage,
    carryLong: carry.long,
    carryShort: carry.short,
    bidAskSpread: spread,
    spreadSlippagePerSide: slippagePerSide,
    commission:
      buyingPower == null
        ? 0
        : isEquityShare
          ? calcMoexEquityShareCommissionRub(buyingPower)
          : calcMoexCommissionRub(buyingPower),
    currency,
  };
}

/** Объём одного форекс-лота в USD (для перевода объёма → quantity) */
export function getBacktestingLegForexVolumeUsdPerLot(symbol: string): number | null {
  if (isBacktestingEurCnhForexLeg(symbol) || isBacktestingEurUsdForexLeg(symbol)) {
    const notional = getBacktestingLegNotionalPerContract(symbol);
    if (notional == null) {
      return null;
    }
    return notional.amount * BACKTESTING_EUR_USD_RATE;
  }
  if (isBacktestingForexLeg(symbol)) {
    const notional = getBacktestingLegNotionalPerContract(symbol);
    return notional?.currency === 'USD' ? notional.amount : null;
  }
  return null;
}

/**
 * Количество для движка по объёму позиции (не ПС и не маржа).
 * MOEX: volume ₽ / цена; форекс: volume $ / объём одного лота.
 */
export function calcBacktestingLegQuantityFromVolume(symbol: string, volume: number, price: number): number | null {
  if (!Number.isFinite(volume) || volume <= 0) {
    return null;
  }

  if (isBacktestingHyperliquidUsdVolumeLeg(symbol)) {
    const lotVolumeUsd = getBacktestingHyperliquidLotNotionalUsd(symbol);
    if (lotVolumeUsd == null || lotVolumeUsd <= 0) {
      return null;
    }
    return volume / lotVolumeUsd;
  }

  const hyperliquidLotVolumeRub = getBacktestingLegHyperliquidVolumeRubPerLot(symbol);
  if (hyperliquidLotVolumeRub != null) {
    return volume / hyperliquidLotVolumeRub;
  }

  if (isBacktestingForexLeg(symbol)) {
    const lotVolumeUsd = getBacktestingLegForexVolumeUsdPerLot(symbol);
    if (lotVolumeUsd == null || lotVolumeUsd <= 0) {
      return null;
    }
    return volume / lotVolumeUsd;
  }

  if (!Number.isFinite(price) || price <= 0) {
    return null;
  }

  return volume / price;
}

/** Число контрактов *RUBF по объёму позиции (для фандинга, без volume/price) */
export function calcBacktestingMoexRubfContractsFromVolume(symbol: string, volume: number): number | null {
  if (!Number.isFinite(volume) || volume <= 0) {
    return null;
  }

  const trimmed = symbol.trim();
  const base = trimmed.split('-')[0] ?? '';
  if (!isMoexRubfTicker(trimmed) && !isMoexRubfTicker(base)) {
    return null;
  }

  const notional = getBacktestingLegNotionalPerContract(symbol);
  if (notional == null) {
    return null;
  }

  const rubPerContract = notional.amount * getBacktestingNotionalRubRate(symbol, notional.currency);
  if (!Number.isFinite(rubPerContract) || rubPerContract <= 0) {
    return null;
  }

  return volume / rubPerContract;
}

/**
 * Контракты для ГО / РЕПО / комиссии.
 * Нельзя брать `quantity` движка: там часто объём/цена (для *RUBF ≈ ×1000 к контрактам).
 */
export function resolveBacktestingMoexMarginContracts(order: {
  symbol: string;
  quantity: number;
  amount: number;
  contracts?: number;
}): number | null {
  if (order.contracts != null && Number.isFinite(order.contracts) && order.contracts > 0) {
    return order.contracts;
  }

  const fromVolume = calcBacktestingMoexRubfContractsFromVolume(order.symbol, order.amount);
  if (fromVolume != null && fromVolume > 0) {
    return fromVolume;
  }

  return null;
}

/**
 * Номинал заявки для отображения: форекс — лоты × объём лота в $, MOEX — цена × кол-во.
 */
export function calcBacktestingLegOrderNotional(symbol: string, quantity: number, price: number): number | null {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return null;
  }

  const hyperliquidLotVolumeRub = getBacktestingLegHyperliquidVolumeRubPerLot(symbol);
  if (hyperliquidLotVolumeRub != null) {
    return quantity * hyperliquidLotVolumeRub;
  }

  if (isBacktestingForexLeg(symbol)) {
    const lotVolumeUsd = getBacktestingLegForexVolumeUsdPerLot(symbol);
    if (lotVolumeUsd == null || lotVolumeUsd <= 0) {
      return null;
    }
    return quantity * lotVolumeUsd;
  }

  if (!Number.isFinite(price) || price <= 0) {
    return null;
  }

  return price * quantity;
}

/**
 * Число лотов/контрактов по заявке (для таблицы заявок и тултипов).
 * MOEX *RUBF и прочие: из объёма amount; форекс: quantity уже в лотах.
 */
export function calcBacktestingLegLotsFromOrder(order: {
  symbol: string;
  quantity: number;
  amount: number;
  contracts?: number;
}): number | null {
  if (order.contracts != null && Number.isFinite(order.contracts) && order.contracts > 0) {
    return order.contracts;
  }

  if (isBacktestingForexLeg(order.symbol)) {
    return order.quantity;
  }

  const rubfContracts = calcBacktestingMoexRubfContractsFromVolume(order.symbol, order.amount);
  if (rubfContracts != null) {
    return rubfContracts;
  }

  const notional = getBacktestingLegNotionalPerContract(order.symbol);
  if (notional == null) {
    return null;
  }

  const rubPerContract = notional.amount * getBacktestingNotionalRubRate(order.symbol, notional.currency);
  if (!Number.isFinite(rubPerContract) || rubPerContract <= 0) {
    return null;
  }

  return order.amount / rubPerContract;
}

/** Формат лотов/контрактов для отображения */
export function formatBacktestingLegLots(lots: number | null): string {
  if (lots == null || !Number.isFinite(lots)) {
    return '—';
  }

  const rounded = Math.round(lots);
  const fractionDigits = Math.abs(lots - rounded) < 1e-6 ? 0 : 4;

  return lots.toLocaleString('ru-RU', {
    minimumFractionDigits: 0,
    maximumFractionDigits: fractionDigits,
  });
}

/** Парсит контракты ноги: пусто или 0 — не торгуем, >0 — объём, отрицательное — ошибка */
export function parseBacktestingLegContracts(raw: string): number | null {
  const normalized = raw.trim().replace(/\s/g, '').replace(',', '.');
  if (!normalized) {
    return 0;
  }
  const value = Number.parseFloat(normalized);
  if (!Number.isFinite(value) || value < 0) {
    return null;
  }
  return value;
}

/** Объёмы ног для движка бектеста по введённому числу контрактов */
export function buildBacktestingLegEngineVolumes(
  legs: { symbol: string }[],
  contractsBySymbol: Record<string, number>,
  live?: BacktestingLiveLegNotionals | null,
): Record<string, number> | null {
  const volumes: Record<string, number> = {};

  for (const leg of legs) {
    const contracts = contractsBySymbol[leg.symbol];
    if (contracts == null) {
      return null;
    }
    if (contracts <= 0) {
      volumes[leg.symbol] = 0;
      continue;
    }
    const metrics = calcBacktestingLegPositionMetrics(leg.symbol, contracts, live);
    if (metrics == null) {
      return null;
    }
    volumes[leg.symbol] = metrics.volume;
  }

  return volumes;
}

/** Символ валюты для подписи полей */
export function getBacktestingLegCurrencyLabel(currency: BacktestingLegDisplayCurrency): string {
  if (currency === 'RUB') {
    return '₽';
  }
  return '$';
}

/** Формат числа для полей объёма, ПС и маржи */
export function formatBacktestingLegMetric(value: number): string {
  return value.toLocaleString('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** Формат с валютой */
export function formatBacktestingLegMetricWithCurrency(value: number, currency: BacktestingLegDisplayCurrency): string {
  return `${formatBacktestingLegMetric(value)} ${getBacktestingLegCurrencyLabel(currency)}`;
}

/** Формат комиссии на одну сделку */
export function formatBacktestingLegCommissionCellValue(metrics: BacktestingLegPositionMetrics): string {
  return formatBacktestingLegMetricWithCurrency(metrics.commission, metrics.currency);
}

/** Формат плеча биржи: `1:26.2` (+ ГО, если есть). */
export function formatBacktestingLegExchangeLeverageCellValue(
  metrics: BacktestingLegPositionMetrics,
): string {
  if (metrics.exchangeLeverage == null || !(metrics.exchangeLeverage > 0)) {
    return '—';
  }
  const leverageLabel = `1:${formatBacktestingExchangeLeverageNumber(metrics.exchangeLeverage)}`;
  if (metrics.initialMarginPerContract != null && metrics.initialMarginPerContract > 0) {
    return `${leverageLabel} · ${formatBacktestingLegMetricWithCurrency(metrics.initialMarginPerContract, metrics.currency)}`;
  }
  return leverageLabel;
}

/** Число плеча для UI (без лишних нулей). */
export function formatBacktestingExchangeLeverageNumber(value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    return '—';
  }
  if (Number.isInteger(value) || Math.abs(value - Math.round(value)) < 0.05) {
    return String(Math.round(value));
  }
  return value.toFixed(1);
}

/** Значение ячейки «Спред»: проскальзывание на одну сделку */
export function formatBacktestingLegSpreadCellValue(metrics: BacktestingLegPositionMetrics): string | null {
  if (metrics.spreadSlippagePerSide == null) {
    return null;
  }

  return formatBacktestingLegMetricWithCurrency(metrics.spreadSlippagePerSide, metrics.currency);
}

/** Подпись поля переноса на покупку / РЕПО */
export function getBacktestingLegCarryLongLabel(symbol: string): string {
  return isBacktestingMoexLeg(symbol) ? i18n.t('backtesting.carryLabels.repo') : i18n.t('backtesting.carryLabels.carryLong');
}

/** Подпись поля переноса на продажу / РЕПО */
export function getBacktestingLegCarryShortLabel(symbol: string): string {
  return isBacktestingMoexLeg(symbol) ? i18n.t('backtesting.carryLabels.repo') : i18n.t('backtesting.carryLabels.carryShort');
}

/** Формат переноса / РЕПО с валютой или «—» */
export function formatBacktestingLegCarryMetric(value: number | null, currency: BacktestingLegDisplayCurrency): string {
  if (value == null || !Number.isFinite(value)) {
    return '—';
  }
  return formatBacktestingLegMetricWithCurrency(value, currency);
}
