// @ts-nocheck
/** Биржа screen TWAP/sizes/ice. */
export type TwapStatsExchange =
  | 'ASTER'
  | 'BINANCE'
  | 'BYBIT'
  | 'BYBIT_SPOT'
  | 'GATE'
  | 'GATE_SPOT'
  | 'BITGET'
  | 'BITGET_SPOT'
  | 'HYPERLIQUID';

/** Суточная статистика фьючерса для колонок списка. */
export interface FuturesDayStat {
  /** Последняя цена. */
  lastPrice: number | null;
  /** Изменение цены за 24 часа, %. */
  changePercent: number | null;
  /** Оборот за 24 часа в котируемой валюте (USDT). */
  turnoverUsdt: number | null;
}

/** Строка тикера, из которой читаются last / 24ч % и оборот. */
export interface FuturesDayTickerRow {
  /** Символ биржи. */
  symbol?: unknown;
  /** Gate futures: contract вместо symbol. */
  contract?: unknown;
  /** Binance/Aster/Bybit/HL: последняя цена. */
  lastPrice?: unknown;
  /** Gate / spot: last. */
  last?: unknown;
  /** Bitget: lastPr. */
  lastPr?: unknown;
  /** Binance/Aster/HL: изменение за 24ч уже в процентах. */
  priceChangePercent?: unknown;
  /** Gate: изменение за 24ч в процентах. */
  change_percentage?: unknown;
  /** Bitget/HL (иногда доля 0.01 = 1%). */
  change24h?: unknown;
  /** Binance/Aster: оборот 24ч в котируемой. */
  quoteVolume?: unknown;
  /** Bitget: usdtVolume. */
  usdtVolume?: unknown;
  /** Gate futures: volume_24h_quote. */
  volume_24h_quote?: unknown;
  /** Gate spot: quote_volume. */
  quote_volume?: unknown;
  /** Hyperliquid: dayNtlVlm. */
  dayNtlVlm?: unknown;
  /** Bybit v5: доля изменения (0.012 = 1.2%). */
  price24hPcnt?: unknown;
  /** Bybit v5: оборот 24ч в котируемой. */
  turnover24h?: unknown;
}

/**
 * Читает last, 24ч % и оборот.
 * Binance/Aster: `lastPrice`, `priceChangePercent`, `quoteVolume`.
 * Bybit: `lastPrice`, `price24hPcnt` — доля, `turnover24h`.
 * Gate: `last`, `change_percentage`, `volume_24h_quote` / `quote_volume`.
 * Bitget: `lastPr`, `change24h` (доля), `quoteVolume` / `usdtVolume`.
 * HL: `lastPrice`, `priceChangePercent` / `change24h`, `dayNtlVlm`.
 */
export function readFuturesDayStat(row: FuturesDayTickerRow): FuturesDayStat {
  return {
    lastPrice: readLastPrice(row),
    changePercent: readChangePercent(row),
    turnoverUsdt:
      readFiniteNumber(row.quoteVolume) ??
      readFiniteNumber(row.turnover24h) ??
      readFiniteNumber(row.usdtVolume) ??
      readFiniteNumber(row.volume_24h_quote) ??
      readFiniteNumber(row.quote_volume) ??
      readFiniteNumber(row.dayNtlVlm),
  };
}

/**
 * Ключ stats в формате screen TWAP.
 * Gate REST: `BTC_USDT` → `BTCUSDT` (как в cexscreen/gate_feed).
 */
export function normalizeDayStatSymbol(raw: string, exchange?: TwapStatsExchange): string {
  const symbol = raw.trim().toUpperCase();
  if (!symbol) return '';
  if (exchange === 'GATE' || exchange === 'GATE_SPOT') {
    return symbol.replaceAll('_', '');
  }
  return symbol;
}

/** Карта symbol → 24ч. Ключ — верхний регистр (для Gate — без `_`). */
export function dayStatsFromTickerRows(
  rows: readonly FuturesDayTickerRow[],
  exchange?: TwapStatsExchange,
): Map<string, FuturesDayStat> {
  const next = new Map<string, FuturesDayStat>();
  for (const row of rows) {
    const symbol = normalizeDayStatSymbol(String(row.symbol ?? row.contract ?? ''), exchange);
    if (!symbol) continue;
    next.set(symbol, readFuturesDayStat(row));
  }
  return next;
}

/** `+1.25%` / `-0.40%`. Пустое значение — тире. */
export function formatChangePercent(value: number | null): string {
  if (value == null) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

/** Полный оборот для подсказки ячейки. */
export function formatTurnoverUsdtTitle(value: number | null): string {
  if (value == null) return '';
  const formatted = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
  return `${formatted} USDT`;
}

/** lastPrice / last / lastPr — первое валидное > 0. */
function readLastPrice(row: FuturesDayTickerRow): number | null {
  const value =
    readFiniteNumber(row.lastPrice) ?? readFiniteNumber(row.last) ?? readFiniteNumber(row.lastPr);
  return value != null && value > 0 ? value : null;
}

/**
 * Bybit `price24hPcnt` — доля; Bitget `change24h` часто доля (|x|≤1);
 * иначе Binance/Gate/HL уже в %.
 */
function readChangePercent(row: FuturesDayTickerRow): number | null {
  const fraction = readFiniteNumber(row.price24hPcnt);
  if (fraction != null) return fraction * 100;
  const direct =
    readFiniteNumber(row.priceChangePercent) ??
    readFiniteNumber(row.change_percentage) ??
    readFiniteNumber(row.change24h);
  if (direct == null) return null;
  // Bitget и часть HL-нормализаций отдают долю (−0.05 = −5%).
  if (row.change24h != null && row.priceChangePercent == null && row.change_percentage == null && Math.abs(direct) <= 1) {
    return direct * 100;
  }
  return direct;
}

function readFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}
