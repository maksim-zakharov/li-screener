// @ts-nocheck
import dayjs from 'dayjs';
import { chartSymbolToKucoinSpotPair } from '../../api/public-ws/kucoin-spot.ws-client';
import { getTickerWithSuffix } from '../../api/utils/tickers';
import { normalizeHyperliquidFuturesSymbol } from '../../api/common/cex/hyperliquid/hyperliquid.service';

/** Интервал обновления тикеров (REST), мс. */
export const SCALPING_TICKERS_POLL_MS = 15_000;
export const SCALPING_TICKERS_POLL_OPTS = { pollingInterval: SCALPING_TICKERS_POLL_MS };

export function parseListingDaysMaxInput(raw: string): number | null {
  const t = raw.trim().replace(/\s/g, '');
  if (t === '') return null;
  const n = Number.parseInt(t, 10);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

/** Целое число календарных дней с даты листинга (0 = сегодня). */
export function daysSinceListing(listingDateMs: number): number {
  return Math.max(0, dayjs().diff(dayjs(listingDateMs), 'day'));
}

/**
 * Разбор поля фильтра объёма (USDT за 24ч): пусто → null, иначе неотрицательное число.
 */
export function parseVolumeFilterInput(raw: string): number | null {
  const t = raw.trim().replace(/\s/g, '').replace(/,/g, '.');
  if (t === '') return null;
  const n = parseFloat(t);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

/**
 * Разбор поля «% 24ч»: пусто → null, иначе число п.п. (может быть отрицательным).
 */
export function parseChangePercentFilterInput(raw: string): number | null {
  const t = raw.trim().replace(/\s/g, '').replace(/,/g, '.');
  if (t === '') return null;
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * Разбор поля фильтра спреда (% от mid, как в колонке «Спред»): пусто → null, иначе неотрицательное число.
 */
export function parseSpreadPercentFilterInput(raw: string): number | null {
  const t = raw.trim().replace(/\s/g, '').replace(/,/g, '.');
  if (t === '') return null;
  const n = parseFloat(t);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

/**
 * Разбор NATR %: пусто → null, иначе неотрицательное число.
 */
export function parseNatrPercentFilterInput(raw: string): number | null {
  return parseSpreadPercentFilterInput(raw);
}

export const EXCHANGES = [
  { id: 'mexc', label: 'MEXC', imgKey: 'MEXC', tvExchange: 'MEXC' },
  { id: 'bybit', label: 'Bybit', imgKey: 'BYBIT', tvExchange: 'BYBIT' },
  { id: 'binance', label: 'Binance', imgKey: 'BINANCE', tvExchange: 'BINANCE' },
  { id: 'gate', label: 'Gate.io', imgKey: 'GATEIO', tvExchange: 'GATEIO' },
  { id: 'okx', label: 'OKX', imgKey: 'OKX', tvExchange: 'OKX' },
  { id: 'bitget', label: 'Bitget', imgKey: 'BITGET', tvExchange: 'BITGET' },
  { id: 'bitmex', label: 'Bitmex', imgKey: 'BITMEX', tvExchange: 'BITMEX' },
  { id: 'kucoin', label: 'KuCoin', imgKey: 'KUCOIN', tvExchange: 'KUCOIN' },
  { id: 'bingx', label: 'BingX', imgKey: 'BINGX', tvExchange: 'BINGX' },
  { id: 'ourbit', label: 'Ourbit', imgKey: 'OURBIT', tvExchange: 'OURBIT' },
  { id: 'blofin', label: 'BloFin', imgKey: 'BLOFIN', tvExchange: 'BLOFIN' },
  { id: 'bitmart', label: 'BitMart', imgKey: 'BITMART', tvExchange: 'BITMART' },
  { id: 'htx', label: 'HTX', imgKey: 'HTX', tvExchange: 'HTX' },
  { id: 'phemex', label: 'Phemex', imgKey: 'PHEMEX', tvExchange: 'PHEMEX' },
  { id: 'xt', label: 'XT', imgKey: 'XT', tvExchange: 'XT' },
  { id: 'hyperliquid', label: 'Hyperliquid', imgKey: 'HYPERLIQUID', tvExchange: 'HYPERLIQUID' },
  { id: 'variational', label: 'Variational', imgKey: 'VARIATIONAL', tvExchange: 'VARIATIONAL' },
  { id: 'aster', label: 'Aster', imgKey: 'ASTER', tvExchange: 'ASTER' },
  { id: 'paradex', label: 'Paradex', imgKey: 'PARADEX', tvExchange: 'PARADEX' },
  { id: 'apex', label: 'ApeX', imgKey: 'APEX', tvExchange: 'APEX' },
  { id: 'hotcoin', label: 'Hotcoin', imgKey: 'HOTCOIN', tvExchange: 'HOTCOIN' },
  { id: 'backpack', label: 'Backpack', imgKey: 'BACKPACK', tvExchange: 'BACKPACK' },
  { id: 'orangex', label: 'OrangeX', imgKey: 'ORANGEX', tvExchange: 'ORANGEX' },
  { id: 'pionex', label: 'Pionex', imgKey: 'PIONEX', tvExchange: 'PIONEX' },
  { id: 'lbank', label: 'LBank', imgKey: 'LBANK', tvExchange: 'LBANK' },
  { id: 'lighter', label: 'Lighter', imgKey: 'LIGHTER', tvExchange: 'LIGHTER' },
  { id: 'kraken', label: 'Kraken', imgKey: 'KRAKEN', tvExchange: 'KRAKEN' },
  { id: 'coinw', label: 'CoinW', imgKey: 'COINW', tvExchange: 'COINW' },
] as const;

export type ExchangeId = (typeof EXCHANGES)[number]['id'];
export type MarketType = 'futures' | 'spot';

export const SPOT_EXCHANGE_IDS: ExchangeId[] = [
  'mexc',
  'gate',
  'bybit',
  'binance',
  'bitget',
  'bitmart',
  'bingx',
  'htx',
  'ourbit',
  'kucoin',
  'orangex',
  'kraken',
  'coinw',
];

export const VALID_EXCHANGE_IDS = new Set<ExchangeId>(EXCHANGES.map((e) => e.id));

export interface ScalpingRow {
  exchange: ExchangeId;
  market: MarketType;
  symbol: string;
  lastPrice: number;
  bid: number;
  ask: number;
  /** Текст цены из API (или без экспоненты), для колонки «Цена». */
  lastPriceDisplay: string;
  /** Текст бида из API (или без экспоненты). */
  bidDisplay: string;
  /** Текст аска из API (или без экспоненты). */
  askDisplay: string;
  /** (ask−bid)/mid в базисных пунктах; −1 если нет данных. */
  spreadBps: number;
  /** NATR % за 10 свечей выбранного ТФ; нет данных — undefined. */
  natrPercent?: number;
  /** Оборот $ за те же 10 свечей ТФ. */
  windowTurnoverUsdt?: number;
  /** Число сделок за те же 10 свечей ТФ (или recent trades за окно). */
  windowTradeCount?: number;
  /** true, если REST recent-trades упёрся в лимит биржи — реальное число больше `windowTradeCount`. */
  windowTradeCountCapped?: boolean;
  changePercent: number;
  volume24hUsdt: number;
  /**
   * Открытый интерес: USDT-номинал, если биржа отдаёт (value), иначе контракты/штуки.
   * `undefined` — в тикере нет поля ОИ.
   */
  openInterest?: number;
  /** Дата листинга (Unix ms): KuCoin Futures, MEXC, Hyperliquid HIP-3 (`lastGrowthModeChangeTime`). */
  listingDateMs?: number;
}

export function kucoinSpotDisplaySymbol(apiSymbol: string): string {
  const m = apiSymbol.trim().match(/^(.+)-USDT$/i);
  if (m) return `${m[1].toUpperCase()}USD`;
  return apiSymbol.replace(/-/g, '');
}

export function getChartTicker(exchangeId: ExchangeId, rawSymbol: string, useFutures: boolean): string {
  const ex = EXCHANGES.find((e) => e.id === exchangeId)?.tvExchange ?? exchangeId.toUpperCase();
  if (!useFutures && exchangeId === 'kucoin') {
    return `${ex}:${chartSymbolToKucoinSpotPair(rawSymbol)}.S`;
  }
  const base =
    rawSymbol
      .replace(/_USDT$/i, '')
      .replace(/-USDT-SWAP$/i, '')
      .replace(/-USDT$/i, '')
      .replace(/USDT$/i, '')
      .trim() || rawSymbol;
  const withSuffix = getTickerWithSuffix(ex, base);
  const ticker = `${ex}:${withSuffix}`;
  return useFutures ? ticker : `${ticker}_spot`;
}

/**
 * Изменение за 24ч в процентах (п.п.) либо как доля (|x|≤1), в зависимости от поля.
 * `price24hPcnt` у многих бирж — доля (например 0.012 = 1.2%), поэтому умножаем на 100.
 * MEXC/Ourbit спот/фьюч чаще отдают долю в `priceChangePercent` / `riseFallRate` без `price24hPcnt` —
 * довод до п.п. для них делается в {@link normalizeRows} (как для Bitget при |x|≤1). Binance — `priceChangePercent` уже в %.
 */
export function getPriceChangePercent(t: Record<string, unknown>): number | undefined {
  const pcnt = t.price24hPcnt;
  if (pcnt != null && pcnt !== '') {
    const n = typeof pcnt === 'string' ? parseFloat(String(pcnt).trim()) : Number(pcnt);
    if (Number.isFinite(n)) return n * 100;
  }
  const v =
    t.priceChangePercent ??
    t.riseFallRate ??
    /** CoinW futures `/tickers` — доля (−0.05 ≈ −5%). */
    t.rise_fall_rate ??
    /** CoinW spot returnTicker — доля строкой. */
    t.percentChange ??
    t.change_percentage ??
    t.change24h ??
    t.fluctuation ??
    /** KuCoin Futures `GET /api/v1/contracts/active` — доля (0.015 ≈ 1.5%). */
    t.priceChgPct ??
    /** KuCoin spot allTickers — доля в `changeRate`. */
    t.changeRate;
  if (typeof v === 'string') {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : undefined;
  }
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return undefined;
}

export function getLastPrice(t: Record<string, unknown>): number {
  const v =
    t.lastPrice ??
    t.last ??
    t.midPx ??
    t.markPx ??
    t.lastPr ??
    t.close ??
    t.price ??
    /** KuCoin Futures contracts/active и др. */
    t.lastTradePrice;
  if (typeof v === 'string') return parseFloat(v) || 0;
  if (typeof v === 'number') return v;
  return 0;
}

export function getOpenPrice(t: Record<string, unknown>): number | undefined {
  const v = t.open24h ?? t.open ?? t.openPrice ?? t.sodUtc0;
  if (typeof v === 'string') {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : undefined;
  }
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return undefined;
}

export function getSymbol(t: Record<string, unknown>): string {
  const s = t.symbol ?? t.contract ?? t.instId ?? t.contract_code ?? t.contractCode ?? t.codeDisplayName ?? t.code ?? '';
  if (typeof s === 'string') return s;
  return String(s);
}

/**
 * Компактное отображение объёма/номинала (USDT): 0 → «0», иначе K/M.
 */
export function formatCompactNotionalUsdt(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n === 0) return '0';
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toFixed(0);
}

export function formatCompactOptionalNotional(n: number | undefined): string {
  if (n == null || !Number.isFinite(n) || n < 0) return '—';
  return formatCompactNotionalUsdt(n);
}

/**
 * Компактный оборот $ за окно свечей; пока грузится — «…».
 */
export function formatWindowTurnoverCell(n: number | undefined, loading: boolean): string {
  if (n != null && Number.isFinite(n) && n >= 0) {
    return formatCompactNotionalUsdt(n);
  }
  return loading ? '…' : '—';
}

/** Первое непустое числовое поле ОИ из сырого тикера (ключи по биржам). */

export function parseListingTimestampMs(raw: unknown): number | undefined {
  if (raw == null || raw === '') return undefined;
  if (typeof raw === 'string' && /[T\-:]/i.test(raw)) {
    const isoMs = Date.parse(raw.trim());
    if (Number.isFinite(isoMs) && isoMs > 0) return isoMs;
  }
  const n = typeof raw === 'string' ? Number.parseFloat(raw.trim()) : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  if (n > 1e16) return Math.floor(n / 1e6);
  if (n < 1e11) return Math.round(n * 1000);
  return Math.round(n);
}

/** Дата листинга из сырого тикера (если поле уже в ответе). */
export function getListingDateMsFromRecord(rec: Record<string, unknown>, exchangeId: ExchangeId, market: MarketType): number | undefined {
  if (exchangeId === 'kucoin' && market === 'futures') {
    return parseListingTimestampMs(rec.firstOpenDate ?? rec.first_open_date);
  }
  if (exchangeId === 'mexc' && market === 'futures') {
    return parseListingTimestampMs(rec.ct ?? rec.createTime ?? rec.openingTime);
  }
  if (exchangeId === 'mexc' && market === 'spot') {
    return parseListingTimestampMs(rec.firstOpenTime ?? rec.first_open_time);
  }
  if (exchangeId === 'hyperliquid' && market === 'futures') {
    return parseListingTimestampMs(rec.listingDateMs ?? rec.lastGrowthModeChangeTime ?? rec.last_growth_mode_change_time);
  }
  return undefined;
}

export function supportsScalpingListingDate(exchangeId: ExchangeId, market: MarketType): boolean {
  return (
    (exchangeId === 'kucoin' && market === 'futures') ||
    (exchangeId === 'mexc' && (market === 'futures' || market === 'spot')) ||
    (exchangeId === 'hyperliquid' && market === 'futures')
  );
}

/** Символ в строке скальпинга: предпочитаем rawSymbol из ответа HL (регистр из API, напр. kPEPE). */
export function hyperliquidScalpingSymbolFromRecord(rec: Record<string, unknown>): string {
  const raw = rec.rawSymbol;
  if (typeof raw === 'string' && raw.trim()) {
    return normalizeHyperliquidFuturesSymbol(raw);
  }
  const fromSymbol = getSymbol(rec);
  return fromSymbol ? normalizeHyperliquidFuturesSymbol(fromSymbol) : '';
}

/** Сравнение символов HL (URL/выделение строки): xyz:TSLA ≡ XYZ:TSLA; kPEPE сохраняет регистр. */
export function hyperliquidScalpingSymbolsEqual(a: string, b: string): boolean {
  const na = normalizeHyperliquidFuturesSymbol(a);
  const nb = normalizeHyperliquidFuturesSymbol(b);
  if (na === nb) return true;
  return na.toUpperCase() === nb.toUpperCase();
}

export function normalizeMexcFuturesSymbolKey(symbol: string): string {
  return symbol.trim().toUpperCase();
}

export function normalizeMexcSpotSymbolKey(symbol: string): string {
  return symbol.trim().toUpperCase();
}

export function enrichScalpingListingDates(
  rows: ScalpingRow[],
  mexcFuturesListingBySymbol: Map<string, number>,
  mexcSpotListingBySymbol: Map<string, number>,
  hyperliquidListingBySymbol: Map<string, number>,
): ScalpingRow[] {
  return rows.map((row) => {
    if (row.listingDateMs != null) return row;
    let ms: number | undefined;
    if (row.exchange === 'mexc' && row.market === 'futures') {
      ms = mexcFuturesListingBySymbol.get(normalizeMexcFuturesSymbolKey(row.symbol));
    } else if (row.exchange === 'mexc' && row.market === 'spot') {
      ms = mexcSpotListingBySymbol.get(normalizeMexcSpotSymbolKey(row.symbol));
    } else if (row.exchange === 'hyperliquid' && row.market === 'futures') {
      ms = hyperliquidListingBySymbol.get(normalizeHyperliquidFuturesSymbol(row.symbol));
    }
    if (ms == null) return row;
    return { ...row, listingDateMs: ms };
  });
}

export function filterRowsByListingDaysMax(rows: ScalpingRow[], listingDaysMaxInput: string): ScalpingRow[] {
  const listingDaysMax = parseListingDaysMaxInput(listingDaysMaxInput);
  if (listingDaysMax == null) return rows;
  return rows.filter((row) => {
    if (!supportsScalpingListingDate(row.exchange, row.market)) return true;
    if (row.listingDateMs == null || row.listingDateMs <= 0) return false;
    return daysSinceListing(row.listingDateMs) <= listingDaysMax;
  });
}

export function formatListingDateCell(listingDateMs: number | undefined): string {
  if (listingDateMs == null || listingDateMs <= 0) return '—';
  return dayjs(listingDateMs).format('DD.MM.YYYY HH:mm');
}

export function getOpenInterest(rec: Record<string, unknown>): number | undefined {
  const read = (key: string): number | undefined => {
    if (!(key in rec)) return undefined;
    const v = rec[key];
    if (v == null || v === '') return undefined;
    const n = typeof v === 'string' ? parseFloat(String(v).trim()) : Number(v);
    if (!Number.isFinite(n) || n < 0) return undefined;
    return n;
  };
  /** Сначала номинал в котируемой (USDT и т.п.), затем количество контрактов. */
  const quoteKeys = [
    'openInterestValue',
    'sumOpenInterestValue',
    'open_interest_value',
    'openInterestUsd',
    'open_interest_usd',
    /** Phemex — в RV (котируемая). */
    'openInterestRv',
    'oiUsd',
    'open_interest_usdt',
  ] as const;
  for (const k of quoteKeys) {
    const n = read(k);
    if (n != null && n > 0) return n;
  }
  const sizeKeys = [
    'openInterest',
    'open_interest',
    'sumOpenInterest',
    'openInterestSize',
    'open_interest_size',
    /** OKX и др. */
    'oi',
    'holdVol',
  ] as const;
  for (const k of sizeKeys) {
    const n = read(k);
    if (n != null && n > 0) return n;
  }
  return undefined;
}

export function getVolume24hUsdt(t: Record<string, unknown>, exchangeId: ExchangeId, market: MarketType): number {
  /** HTX фьючи (`batch_merged`) и спот (`/market/tickers`) — оборот в USDT в поле `vol`. */
  if (exchangeId === 'htx' && (market === 'futures' || market === 'spot')) {
    const hv = t.vol;
    if (hv != null && hv !== '') {
      if (typeof hv === 'string') {
        const n = parseFloat(hv);
        if (Number.isFinite(n) && n >= 0) return n;
      }
      if (typeof hv === 'number' && Number.isFinite(hv) && hv >= 0) return hv;
    }
  }

  let v =
    /** Hyperliquid metaAndAssetCtxs — номинал 24ч в котируемой. */
    t.dayNtlVlm ??
    t.volume24hUsdt ??
    /** Gate.io futures USDT-M `GET /api/v4/futures/usdt/tickers`. */
    t.volume_24h ??
    /** Gate.io spot `GET /api/v4/spot/tickers` — оборот в котируемой. */
    t.quote_volume ??
    /** KuCoin Futures `contracts/active` — оборот котируемой за 24ч */
    t.turnoverOf24h ??
    t.turnover_24h ??
    t.volume24hUsdt ??
    t.volume24 ??
    t.quoteVolume ??
    /** BitMart spot V3 `qv_24h` — оборот в котируемой за 24ч. */
    t.qv_24h ??
    t.turnover24h ??
    t.volCcy ??
    t.turnoverRv ??
    t.volumeRq ??
    t.turnover ??
    t.size24 ??
    t.amount24;

  if (['mexc', 'ourbit'].includes(exchangeId) && market === 'futures') {
    v = t.amount24;
  }
  if (exchangeId === 'gate' && market === 'spot') {
    v = t.quote_volume ?? t.quoteVolume;
  }
  if (exchangeId === 'kucoin' && market === 'futures') {
    v = t.turnoverOf24h;
  }
  if (exchangeId === 'kucoin' && market === 'spot') {
    v = t.volValue;
  }
  if (typeof v === 'string') return parseFloat(v) || 0;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return 0;
}

/** Ключи полей последней цены (порядок как в {@link getLastPrice}). */
const LAST_PRICE_FIELD_KEYS = ['lastPrice', 'last', 'lastPr', 'close', 'price', 'lastTradePrice', 'markPrice'] as const;
/** Ключи поля bid (порядок как в {@link getBidAsk}). MEXC/Ourbit фьючи — `bid1`; Gate — `highest_bid`. */
const BID_FIELD_KEYS = [
  'bid1',
  'bidPrice',
  'bid1Price',
  'bestBidPrice',
  'bidPx',
  'bidRp',
  'bid',
  'bestBid',
  'buyOne',
  'bidPr',
  'highest_bid',
] as const;
/** Ключи поля ask (порядок как в {@link getBidAsk}). MEXC/Ourbit фьючи — `ask1`; Gate — `lowest_ask`. */
const ASK_FIELD_KEYS = [
  'ask1',
  'askPrice',
  'ask1Price',
  'bestAskPrice',
  'askPx',
  'askRp',
  'ask',
  'bestAsk',
  'sellOne',
  'askPr',
  'lowest_ask',
] as const;

/**
 * Число в десятичную строку без научной нотации (для случая, когда в ответе число, а не строка).
 */
export function numberToPlainDecimalString(n: number): string {
  if (!Number.isFinite(n)) return '';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  return sign + abs.toLocaleString('en-US', { maximumFractionDigits: 20, useGrouping: false });
}

/** Относительный спред к mid: (ask−bid)/((bid+ask)/2) в bps; −1 если невалидно. */
export function computeSpreadBps(bid: number, ask: number): number {
  if (!(bid > 0 && ask > 0 && ask >= bid)) return -1;
  const mid = (bid + ask) / 2;
  if (!(mid > 0)) return -1;
  return ((ask - bid) / mid) * 10000;
}

export function formatSpreadCell(bps: number): string {
  if (bps < 0 || !Number.isFinite(bps)) return '—';
  const pctOfMid = bps / 100;
  return `${pctOfMid.toFixed(2)}%`;
}

/**
 * Первое подходящее значение из цепочки ключей: строка как есть, число — через {@link numberToPlainDecimalString}.
 */
export function scalarDisplayFromChain(rec: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const v = rec[key];
    if (v == null || v === '') continue;
    if (typeof v === 'string') {
      const t = v.trim();
      if (t !== '') return t;
    }
    if (typeof v === 'number' && Number.isFinite(v)) {
      return numberToPlainDecimalString(v);
    }
  }
  return '';
}

export function getBidAsk(rec: Record<string, unknown>): { bid: number; ask: number } {
  const bidRaw =
    rec.buy ??
    rec.bid1 ??
    rec.bidPrice ??
    rec.bid1Price ??
    rec.bestBidPrice ??
    rec.bidPx ??
    rec.bidRp ??
    rec.bid ??
    rec.bestBid ??
    rec.buyOne ??
    rec.bidPr ??
    /** Gate.io spot/futures tickers. */
    rec.highest_bid;
  const askRaw =
    rec.sell ??
    rec.ask1 ??
    rec.askPrice ??
    rec.ask1Price ??
    rec.bestAskPrice ??
    rec.askPx ??
    rec.askRp ??
    rec.ask ??
    rec.bestAsk ??
    rec.sellOne ??
    rec.askPr ??
    /** Gate.io spot/futures tickers. */
    rec.lowest_ask;
  const bid = typeof bidRaw === 'string' ? parseFloat(bidRaw) : typeof bidRaw === 'number' ? bidRaw : NaN;
  const ask = typeof askRaw === 'string' ? parseFloat(askRaw) : typeof askRaw === 'number' ? askRaw : NaN;
  return { bid: Number.isFinite(bid) ? bid : 0, ask: Number.isFinite(ask) ? ask : 0 };
}

export function normalizeRows(raw: unknown[], exchangeId: ExchangeId, market: MarketType): ScalpingRow[] {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((t) => {
      const rec = t as Record<string, unknown>;
      let symbol = getSymbol(rec);
      if (exchangeId === 'hyperliquid' && market === 'futures') {
        symbol = hyperliquidScalpingSymbolFromRecord(rec);
      }
      if (exchangeId === 'kucoin' && market === 'spot') {
        symbol = kucoinSpotDisplaySymbol(symbol);
      }
      const lastPrice = getLastPrice(rec);
      const { bid, ask } = getBidAsk(rec);
      const lastPriceDisplay =
        scalarDisplayFromChain(rec, LAST_PRICE_FIELD_KEYS) || (lastPrice > 0 ? numberToPlainDecimalString(lastPrice) : '');
      const bidDisplay = scalarDisplayFromChain(rec, BID_FIELD_KEYS) || (bid > 0 ? numberToPlainDecimalString(bid) : '');
      const askDisplay = scalarDisplayFromChain(rec, ASK_FIELD_KEYS) || (ask > 0 ? numberToPlainDecimalString(ask) : '');
      const spreadBps = computeSpreadBps(bid, ask);
      let changePercent = getPriceChangePercent(rec);
      if (changePercent == null) {
        const open = getOpenPrice(rec);
        if (open != null && open > 0 && lastPrice > 0) {
          changePercent = ((lastPrice - open) / open) * 100;
        } else {
          changePercent = 0;
        }
      }
      /**
       * Доля (0.014) вместо процентов: Bitget, MEXC, Ourbit, CoinW; KuCoin — `priceChgPct` / spot `changeRate`.
       * Binance (спот/фьюч `priceChangePercent`) — уже в процентах, не домножаем.
       */
      if (
        (exchangeId === 'bitget' ||
          exchangeId === 'mexc' ||
          exchangeId === 'ourbit' ||
          exchangeId === 'coinw' ||
          (exchangeId === 'kucoin' && (market === 'futures' || market === 'spot'))) &&
        Number.isFinite(changePercent) &&
        Math.abs(changePercent) <= 1
      ) {
        changePercent *= 100;
      }
      const volume24hUsdt = getVolume24hUsdt(rec, exchangeId, market);
      const openInterest = getOpenInterest(rec);
      const listingDateMs = supportsScalpingListingDate(exchangeId, market)
        ? getListingDateMsFromRecord(rec, exchangeId, market)
        : undefined;
      return {
        exchange: exchangeId,
        market,
        symbol,
        lastPrice,
        bid,
        ask,
        lastPriceDisplay,
        bidDisplay,
        askDisplay,
        spreadBps,
        changePercent,
        volume24hUsdt,
        ...(openInterest != null && { openInterest }),
        ...(listingDateMs != null && { listingDateMs }),
      };
    })
    .filter((x) => {
      if (!x.symbol) return false;
      if (
        exchangeId === 'backpack' ||
        exchangeId === 'htx' ||
        exchangeId === 'hotcoin' ||
        exchangeId === 'lighter' ||
        exchangeId === 'variational' ||
        exchangeId === 'coinw'
      ) {
        return true;
      }
      return x.lastPrice > 0;
    });
}
