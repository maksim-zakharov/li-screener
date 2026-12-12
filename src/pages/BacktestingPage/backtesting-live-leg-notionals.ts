// @ts-nocheck
import { extractAlorGatewayQuotePrice } from '@/api/utils/alor-gateway-quote-price';
import { hyperliquidService } from '@/api/common/cex/hyperliquid/hyperliquid.service';
import { fetchForexAlor } from '@/api/common/forex-alor-fetch';
import {
  fetchMoexIssContractVolumeByShortnameMap,
  fetchMoexIssInitialMarginByShortnameMap,
  normalizeMoexIssShortnameKey,
} from '@/api/common/moex/moex-iss-initial-margin';
import { isFuturesTicker, isMoexNamedPerpetualTicker, isMoexPreferredShareTicker } from '@/api/utils/tickers';
import { buildForexAlorGatewayBase } from '@/utils';
import { getBacktestingLegAmountKey } from './backtesting-config';
import { pickBacktestingHyperliquidLotNotionalsForSymbols } from './backtesting-leg-buying-power';

/** Static fallback объёма MIX (₽), если ISS ещё не ответил */
const MIX_VOLUME_RUB_FALLBACK = 250_250;
/** Static fallback ГО MIX (₽) */
const MIX_INITIAL_MARGIN_RUB_FALLBACK = 27_373;
/** Static fallback ГО IMOEXF (₽) */
const IMOEXF_INITIAL_MARGIN_RUB_FALLBACK = 2_519;

function staticMoexInitialMarginRubFallback(symbol: string): number | null {
  const bare = symbol.replace(/^MOEX:/i, '').trim().toUpperCase();
  const base = getBacktestingLegAmountKey(bare);
  if (base === 'MIX') {
    return MIX_INITIAL_MARGIN_RUB_FALLBACK;
  }
  if (bare === 'IMOEXF' || base === 'IMOEXF') {
    return IMOEXF_INITIAL_MARGIN_RUB_FALLBACK;
  }
  return null;
}

/** Обычки TQBR в бэктесте (префы — через isMoexPreferredShareTicker) */
const BACKTESTING_LIVE_MOEX_EQUITY_ORDINARY = new Set(['RTKM', 'TATN', 'SBER', 'MTLR', 'BANE']);

/** Live-номиналы ног для расчёта объёма позиции на бэктесте */
export interface BacktestingLiveLegNotionals {
  /** `HYPERLIQUID:xyz:GOLD` → USD за 1 лот (mark/mid) */
  hyperliquidUsdBySymbol?: Record<string, number> | null;
  /** `GOLD-6.26` / `GOLD` → ₽ за 1 контракт (цена / minstep × pricestep) */
  moexVolumeRubBySymbol?: Record<string, number> | null;
  /** `GOLD-6.26` / `USDRUBF` → биржевое ГО ISS (₽) на 1 контракт */
  moexInitialMarginRubBySymbol?: Record<string, number> | null;
}

/** Live MOEX: объём и ГО по алиасам ног */
export interface BacktestingMoexLiveLegBundle {
  /** Объём 1 контракта, ₽ */
  volumes: Record<string, number>;
  /** Биржевое ГО ISS на 1 контракт, ₽ */
  initialMargins: Record<string, number>;
}

/** Нога для live-запроса: ключ UI + тикер API */
export interface BacktestingLiveMoexLegRef {
  /** Ключ в метриках / volumeLegs (`GOLD` или `GOLD-6.26`) */
  symbol: string;
  /** Тикер для Alor (`GOLD-6.26`) */
  fetchSymbol: string;
}

/** minstep / pricestep с Alor Security */
export interface BacktestingMoexPnlScale {
  /** Шаг цены (minstep) */
  minstep: number;
  /** Стоимость шага в ₽ на 1 лот (pricestep) */
  pricestep: number;
}

/**
 * Тикер для live-цены/пункта: текущий торгуемый контракт, не выбранный в бэктесте.
 * `GOLD-6.26` + фронт `12.26` → `GOLD-12.26`; `GLDRUBF` / `GAZPF` / спот без изменений.
 */
export function resolveBacktestingLiveMoexFetchSymbol(
  symbol: string,
  frontContractLabel: string | null,
): string {
  const trimmed = symbol.replace(/^MOEX:/i, '').trim();
  if (!trimmed || frontContractLabel == null || !frontContractLabel.trim()) {
    return trimmed || symbol;
  }
  const base = getBacktestingLegAmountKey(trimmed);
  if (isFuturesTicker(trimmed)) {
    return `${base}-${frontContractLabel.trim()}`;
  }
  /** Именованные вечные (GAZPF/SBERF) и *RUBF — без квартального суффикса */
  if (isMoexNamedPerpetualTicker(trimmed) || /RUBF$/i.test(base)) {
    return trimmed;
  }
  /** Акции TQBR (RTKM/TATN/префы) — без суффикса фьючерса */
  const equityBare = trimmed.toUpperCase();
  if (BACKTESTING_LIVE_MOEX_EQUITY_ORDINARY.has(equityBare) || isMoexPreferredShareTicker(trimmed)) {
    return trimmed;
  }
  /** Шаблонная нога без квартала (`GOLD` / `SI`) в режиме «все контракты» */
  if (/^[A-Za-z][A-Za-z0-9]*$/.test(base)) {
    return `${base}-${frontContractLabel.trim()}`;
  }
  return trimmed;
}

/**
 * Объём 1 контракта MOEX в ₽: цена × (pricestep / minstep).
 */
export function calcBacktestingMoexContractVolumeRub(
  price: number,
  scale: BacktestingMoexPnlScale,
): number | null {
  if (!Number.isFinite(price) || price <= 0) {
    return null;
  }
  if (!(scale.minstep > 0) || !(scale.pricestep > 0)) {
    return null;
  }
  return (price / scale.minstep) * scale.pricestep;
}

/**
 * Парсит minstep / pricestep из ответа Alor Security (Simple/Heavy).
 */
export function parseBacktestingMoexPnlScaleFromSecurity(
  row: Record<string, unknown> | null | undefined,
): BacktestingMoexPnlScale | null {
  if (row == null) {
    return null;
  }
  const minstepRaw = row.minstep ?? row.minStep ?? row.MinStep;
  const pricestepRaw = row.pricestep ?? row.priceStep ?? row.stepPrice ?? row.PriceStep;
  const lotsizeRaw = row.lotsize ?? row.lotSize ?? row.LotSize;
  const minstep = typeof minstepRaw === 'number' ? minstepRaw : Number.parseFloat(String(minstepRaw ?? ''));
  let pricestep = typeof pricestepRaw === 'number' ? pricestepRaw : Number.parseFloat(String(pricestepRaw ?? ''));
  const lotsize = typeof lotsizeRaw === 'number' ? lotsizeRaw : Number.parseFloat(String(lotsizeRaw ?? ''));

  if (!Number.isFinite(minstep) || minstep <= 0) {
    return null;
  }
  if (!Number.isFinite(pricestep) || pricestep <= 0) {
    /** lotsize=1 для *RUBF / перпов, если в security нет lotsize/pricestep */
    const effectiveLot = Number.isFinite(lotsize) && lotsize > 0 ? lotsize : 1;
    pricestep = effectiveLot * minstep;
  }
  return { minstep, pricestep };
}

/** Нормализует ответ getSecurity к одной строке. */
export function securityRowFromResponse(row: unknown): Record<string, unknown> | null {
  if (row == null) {
    return null;
  }
  if (Array.isArray(row)) {
    return row.length > 0 ? securityRowFromResponse(row[0]) : null;
  }
  if (typeof row !== 'object') {
    return null;
  }
  const obj = row as Record<string, unknown>;
  if (obj.minstep != null || obj.minStep != null || obj.pricestep != null || obj.priceStep != null) {
    return obj;
  }
  const nested = obj.data ?? obj.result ?? obj.payload ?? obj.security;
  if (nested != null && nested !== row) {
    return securityRowFromResponse(nested);
  }
  return obj;
}

/** Таймаут Alor quote/security — не блокировать ISS-объём (MIX и др.). */
const MOEX_ALOR_VOLUME_FETCH_TIMEOUT_MS = 2_500;

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } finally {
    if (timer != null) {
      clearTimeout(timer);
    }
  }
}

/** Котировка одного тикера MOEX: Alor MD при токене, иначе gateway. */
async function fetchMoexLastPrice(symbol: string): Promise<number | null> {
  const bare = symbol.replace(/^MOEX:/i, '').trim();
  if (!bare) {
    return null;
  }
  try {
    const { fetchAlorMdQuotesDirect, hasAlorAccessToken } = await import('../../api/utils/alor-md-direct');
    if (hasAlorAccessToken()) {
      const direct = await withTimeout(fetchAlorMdQuotesDirect('MOEX', bare), MOEX_ALOR_VOLUME_FETCH_TIMEOUT_MS);
      if (direct != null) {
        const price = extractAlorGatewayQuotePrice(direct);
        if (price != null && price > 0) {
          return price;
        }
      }
    }
    const res = await withTimeout(
      fetchForexAlor(`${buildForexAlorGatewayBase()}/alor/quotes/${encodeURIComponent(bare)}`),
      MOEX_ALOR_VOLUME_FETCH_TIMEOUT_MS,
    );
    if (res == null || !res.ok) {
      return null;
    }
    const payload: unknown = await res.json();
    const price = extractAlorGatewayQuotePrice(payload);
    return price != null && price > 0 ? price : null;
  } catch {
    return null;
  }
}

/** Security MOEX: Alor MD при токене, иначе gateway (Simple — minstep/pricestep для объёма). */
async function fetchMoexSecurityRow(symbol: string): Promise<Record<string, unknown> | null> {
  const bare = symbol.replace(/^MOEX:/i, '').trim();
  if (!bare) {
    return null;
  }
  try {
    const { fetchAlorMdSecurityDirect, hasAlorAccessToken } = await import('../../api/utils/alor-md-direct');
    if (hasAlorAccessToken()) {
      const direct = await withTimeout(fetchAlorMdSecurityDirect('MOEX', bare), MOEX_ALOR_VOLUME_FETCH_TIMEOUT_MS);
      if (direct) {
        return securityRowFromResponse(direct);
      }
    }
    const res = await withTimeout(
      fetchForexAlor(
        `${buildForexAlorGatewayBase()}/alor/securities/MOEX/${encodeURIComponent(bare)}?format=Simple`,
      ),
      MOEX_ALOR_VOLUME_FETCH_TIMEOUT_MS,
    );
    if (res == null || !res.ok) {
      return null;
    }
    return securityRowFromResponse(await res.json());
  } catch {
    return null;
  }
}

/**
 * Цена × стоимость пункта для одного MOEX-тикера (1 контракт в ₽).
 */
export async function fetchBacktestingMoexContractVolumeRub(symbol: string): Promise<number | null> {
  const bare = symbol.replace(/^MOEX:/i, '').trim();
  if (!bare) {
    return null;
  }
  try {
    const [securityRow, quotePrice] = await Promise.all([fetchMoexSecurityRow(bare), fetchMoexLastPrice(bare)]);
    const scale = parseBacktestingMoexPnlScaleFromSecurity(securityRow);
    const priceFromSecurity =
      securityRow != null ? extractAlorGatewayQuotePrice(securityRow) : undefined;
    const price = quotePrice ?? (priceFromSecurity != null && priceFromSecurity > 0 ? priceFromSecurity : null);
    if (scale == null || price == null) {
      return null;
    }
    return calcBacktestingMoexContractVolumeRub(price, scale);
  } catch {
    return null;
  }
}

/** Объём (Alor) и биржевое ГО (ISS) одного MOEX-тикера. */
export async function fetchBacktestingMoexContractLiveMetrics(
  symbol: string,
): Promise<{ volumeRub: number | null; initialMarginRub: number | null }> {
  const bare = symbol.replace(/^MOEX:/i, '').trim();
  if (!bare) {
    return { volumeRub: null, initialMarginRub: null };
  }
  try {
    const [alorVolumeRub, issMargins, issVolumes] = await Promise.all([
      fetchBacktestingMoexContractVolumeRub(bare),
      fetchMoexIssInitialMarginByShortnameMap(),
      fetchMoexIssContractVolumeByShortnameMap(),
    ]);
    const key = normalizeMoexIssShortnameKey(bare);
    const volumeRub =
      alorVolumeRub != null && alorVolumeRub > 0 ? alorVolumeRub : (issVolumes.get(key) ?? null);
    const initialMarginRub = issMargins.get(key) ?? null;
    return { volumeRub, initialMarginRub };
  } catch {
    return { volumeRub: null, initialMarginRub: null };
  }
}

/**
 * Live-объёмы (Alor, fallback ISS settle/minstep×stepprice) и биржевое ГО (ISS) для MOEX-ног.
 * Ключи: и `symbol` (UI), и `fetchSymbol` (контракт с кварталом).
 */
export async function fetchBacktestingMoexLiveLegBundle(
  legs: BacktestingLiveMoexLegRef[],
): Promise<BacktestingMoexLiveLegBundle> {
  const byFetch = new Map<string, string[]>();
  for (const leg of legs) {
    const symbol = leg.symbol.trim();
    const fetchSymbol = (leg.fetchSymbol || leg.symbol).replace(/^MOEX:/i, '').trim();
    if (!symbol || !fetchSymbol) {
      continue;
    }
    const aliases = byFetch.get(fetchSymbol) ?? [];
    if (!aliases.includes(symbol)) {
      aliases.push(symbol);
    }
    if (!aliases.includes(fetchSymbol)) {
      aliases.push(fetchSymbol);
    }
    byFetch.set(fetchSymbol, aliases);
  }

  const volumes: Record<string, number> = {};
  const initialMargins: Record<string, number> = {};
  /** ISS — база (как ГО у SI/CNY/MIX); Alor поверх, если отдал цену×пункт */
  const [issMargins, issVolumes] = await Promise.all([
    fetchMoexIssInitialMarginByShortnameMap().catch(() => new Map<string, number>()),
    fetchMoexIssContractVolumeByShortnameMap().catch(() => new Map<string, number>()),
  ]);

  for (const [fetchSymbol, aliases] of byFetch.entries()) {
    const key = normalizeMoexIssShortnameKey(fetchSymbol);
    const amountKey = getBacktestingLegAmountKey(fetchSymbol);
    const aliasKeys = [...aliases];
    if (!aliasKeys.includes(amountKey)) {
      aliasKeys.push(amountKey);
    }

    const margin = issMargins.get(key) ?? staticMoexInitialMarginRubFallback(fetchSymbol);
    if (margin != null && margin > 0) {
      for (const alias of aliasKeys) {
        initialMargins[alias] = margin;
      }
    }

    let issVolume = issVolumes.get(key) ?? null;
    if (issVolume == null && getBacktestingLegAmountKey(fetchSymbol) === 'MIX') {
      issVolume = MIX_VOLUME_RUB_FALLBACK;
    }
    if (issVolume != null && issVolume > 0) {
      for (const alias of aliasKeys) {
        volumes[alias] = issVolume;
      }
    }
  }

  await Promise.all(
    [...byFetch.entries()].map(async ([fetchSymbol, aliases]) => {
      const volumeRub = await fetchBacktestingMoexContractVolumeRub(fetchSymbol);
      if (volumeRub == null || !(volumeRub > 0)) {
        return;
      }
      const amountKey = getBacktestingLegAmountKey(fetchSymbol);
      const aliasKeys = [...aliases];
      if (!aliasKeys.includes(amountKey)) {
        aliasKeys.push(amountKey);
      }
      for (const alias of aliasKeys) {
        volumes[alias] = volumeRub;
      }
    }),
  );

  return { volumes, initialMargins };
}

/**
 * Live-объёмы ₽ для выбранных MOEX-ног.
 * Ключи: и `symbol` (UI), и `fetchSymbol` (контракт с кварталом).
 */
export async function fetchBacktestingMoexLiveVolumesRub(
  legs: BacktestingLiveMoexLegRef[],
): Promise<Record<string, number>> {
  const bundle = await fetchBacktestingMoexLiveLegBundle(legs);
  return bundle.volumes;
}

/** Версия кэша live MOEX — сброс бандлов без ГО MIX. */
const MOEX_LIVE_BUNDLE_CACHE_VERSION = 'iss-go-v3';

/** Кэш live MOEX: объём + ГО на набор ног. */
const moexLiveBundleByLegsKey = new Map<string, BacktestingMoexLiveLegBundle>();
/** Inflight-запросы MOEX по тому же ключу (Strict Mode / параллельные mount). */
const moexLiveBundleInflightByLegsKey = new Map<string, Promise<BacktestingMoexLiveLegBundle>>();
/** Кэш HL USD/лот: один ответ на набор HL-символов. */
const hyperliquidLotNotionalsBySymbolsKey = new Map<string, Record<string, number>>();
/** Inflight HL-номиналы по тому же ключу символов. */
const hyperliquidLotNotionalsInflightBySymbolsKey = new Map<string, Promise<Record<string, number>>>();

function moexLiveBundleCacheKey(legsKey: string): string {
  return `${MOEX_LIVE_BUNDLE_CACHE_VERSION}:${legsKey}`;
}

/** Сброс кэшей live-номиналов (тесты). */
export function clearBacktestingLiveLegNotionalsCache(): void {
  moexLiveBundleByLegsKey.clear();
  moexLiveBundleInflightByLegsKey.clear();
  hyperliquidLotNotionalsBySymbolsKey.clear();
  hyperliquidLotNotionalsInflightBySymbolsKey.clear();
}

/** Читает закэшированный MOEX bundle по ключу ног. */
export function getCachedBacktestingMoexLiveBundle(legsKey: string): BacktestingMoexLiveLegBundle | null {
  if (!legsKey) {
    return null;
  }
  return moexLiveBundleByLegsKey.get(moexLiveBundleCacheKey(legsKey)) ?? null;
}

/** Читает закэшированные MOEX ₽ по ключу ног. */
export function getCachedBacktestingMoexLiveVolumes(legsKey: string): Record<string, number> | null {
  return getCachedBacktestingMoexLiveBundle(legsKey)?.volumes ?? null;
}

/**
 * Live MOEX bundle с кэшем: повторный вызов с тем же `legsKey` не ходит в сеть.
 */
export async function fetchBacktestingMoexLiveLegBundleCached(
  legsKey: string,
  legs: BacktestingLiveMoexLegRef[],
): Promise<BacktestingMoexLiveLegBundle> {
  if (!legsKey) {
    return { volumes: {}, initialMargins: {} };
  }
  const cacheKey = moexLiveBundleCacheKey(legsKey);
  const cached = moexLiveBundleByLegsKey.get(cacheKey);
  if (cached != null) {
    return cached;
  }
  const inflight = moexLiveBundleInflightByLegsKey.get(cacheKey);
  if (inflight != null) {
    return inflight;
  }
  const promise = fetchBacktestingMoexLiveLegBundle(legs)
    .then((bundle) => {
      moexLiveBundleByLegsKey.set(cacheKey, bundle);
      moexLiveBundleInflightByLegsKey.delete(cacheKey);
      return bundle;
    })
    .catch((error: unknown) => {
      moexLiveBundleInflightByLegsKey.delete(cacheKey);
      throw error;
    });
  moexLiveBundleInflightByLegsKey.set(cacheKey, promise);
  return promise;
}

/**
 * Live MOEX ₽ с кэшем: повторный вызов с тем же `legsKey` не ходит в сеть.
 */
export async function fetchBacktestingMoexLiveVolumesRubCached(
  legsKey: string,
  legs: BacktestingLiveMoexLegRef[],
): Promise<Record<string, number>> {
  const bundle = await fetchBacktestingMoexLiveLegBundleCached(legsKey, legs);
  return bundle.volumes;
}

/** Читает закэшированные HL номиналы по ключу символов. */
export function getCachedBacktestingHyperliquidLotNotionals(
  symbolsKey: string,
): Record<string, number> | null {
  if (!symbolsKey) {
    return null;
  }
  return hyperliquidLotNotionalsBySymbolsKey.get(symbolsKey) ?? null;
}

/**
 * Пишет HL номиналы в кэш.
 * Пустую карту не кэшируем — иначе после сбоя dex `xyz` объём HL навсегда «—».
 */
export function setCachedBacktestingHyperliquidLotNotionals(
  symbolsKey: string,
  map: Record<string, number>,
): void {
  if (!symbolsKey) {
    return;
  }
  if (Object.keys(map).length === 0) {
    return;
  }
  hyperliquidLotNotionalsBySymbolsKey.set(symbolsKey, map);
}

/**
 * Live USD/лот для выбранных HL-ног: только нужные perp-dex (`xyz` для GOLD и т.п.).
 */
export async function fetchBacktestingHyperliquidLotNotionals(
  symbols: readonly string[],
): Promise<Record<string, number>> {
  const selected = symbols.map((symbol) => symbol.trim()).filter(Boolean);
  if (selected.length === 0) {
    return {};
  }
  const coins = selected.map((symbol) => symbol.replace(/^HYPERLIQUID:/i, ''));
  const tickers = await hyperliquidService.fetchFuturesTickersForCoinsRouted(coins);
  return pickBacktestingHyperliquidLotNotionalsForSymbols(tickers, selected);
}

/**
 * Live HL USD/лот с кэшем: повторный вызов с тем же `symbolsKey` не ходит в сеть.
 * Пустой ответ не кэшируется — можно повторить после сбоя dex.
 */
export async function fetchBacktestingHyperliquidLotNotionalsCached(
  symbolsKey: string,
  symbols: readonly string[],
): Promise<Record<string, number>> {
  if (!symbolsKey) {
    return {};
  }
  const cached = hyperliquidLotNotionalsBySymbolsKey.get(symbolsKey);
  if (cached != null && Object.keys(cached).length > 0) {
    return cached;
  }
  const inflight = hyperliquidLotNotionalsInflightBySymbolsKey.get(symbolsKey);
  if (inflight != null) {
    return inflight;
  }
  const promise = fetchBacktestingHyperliquidLotNotionals(symbols)
    .then((map) => {
      if (Object.keys(map).length > 0) {
        hyperliquidLotNotionalsBySymbolsKey.set(symbolsKey, map);
      }
      hyperliquidLotNotionalsInflightBySymbolsKey.delete(symbolsKey);
      return map;
    })
    .catch((error: unknown) => {
      hyperliquidLotNotionalsInflightBySymbolsKey.delete(symbolsKey);
      throw error;
    });
  hyperliquidLotNotionalsInflightBySymbolsKey.set(symbolsKey, promise);
  return promise;
}
