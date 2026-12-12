// @ts-nocheck
/** Уровень стакана для canvas-виджета /scalping. */
export interface ScalpingOrderbookLevel {
  /** Цена */
  price: number;
  /** Объём в монете */
  qty: number;
}

/** Нормализованный стакан. */
export interface ScalpingOrderbookBook {
  /** Биды по убыванию цены */
  bids: ScalpingOrderbookLevel[];
  /** Аски по возрастанию цены */
  asks: ScalpingOrderbookLevel[];
}

/** Сторона тейкера в ленте принтов. */
export type ScalpingOrderbookTradeSide = 'buy' | 'sell';

/** Сделка для ленты принтов. */
export interface ScalpingOrderbookTrade {
  /** Время, мс */
  timeMs: number;
  /** Цена */
  price: number;
  /** Объём в монете */
  qty: number;
  /** Нотионал USDT (qty × price) */
  quoteQty: number;
  /** Сторона тейкера */
  side: ScalpingOrderbookTradeSide;
}

/** Агрегированный кластер сделок (окно 200 мс) для шариков ленты. */
export interface ScalpingOrderbookTradeCluster {
  /** Начало окна, мс */
  timeMs: number;
  /**
   * Время первого принта в кластере, мс.
   * Порядок на ленте — по факту исполнения, не buy-перед-sell в одном бакете.
   */
  firstTimeMs: number;
  /**
   * Порядковый номер первого принта (внутри одного ms — кто раньше в потоке).
   */
  firstOrd: number;
  /** Сторона тейкера */
  side: ScalpingOrderbookTradeSide;
  /** Суммарный объём в монете */
  qty: number;
  /** Суммарный нотионал USDT */
  quoteQty: number;
  /** Мин. цена в окне */
  minPrice: number;
  /** Макс. цена в окне */
  maxPrice: number;
  /** Число исходных сделок */
  count: number;
}

/** Биржи, для которых пока есть подписка стакана/принтов на /scalping. */
export const SCALPING_ORDERBOOK_EXCHANGES = ['hyperliquid', 'aster'] as const;

/** Id биржи с поддержкой стакана на /scalping. */
export type ScalpingOrderbookExchangeId = (typeof SCALPING_ORDERBOOK_EXCHANGES)[number];

/**
 * Поддерживается ли стакан для биржи+рынка на /scalping.
 * Пока только Hyperliquid и Aster (фьючерсы).
 */
export function isScalpingOrderbookSupported(exchangeId: string, market: 'spot' | 'futures'): boolean {
  if (market !== 'futures') return false;
  const id = exchangeId.trim().toLowerCase();
  return id === 'hyperliquid' || id === 'aster';
}
