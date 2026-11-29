import { withAlpha } from '@/ClusterChart/deps/components/tw-chart-theme';
import { readCssVar } from '@/ClusterChart/deps/lib/css-color';

/**
 * Цвета buy/sell стакана из CSS (`--success` / `--destructive` и производные).
 * Источник истины — `src/index.css`.
 *
 * Soft/bg для canvas собираем через {@link withAlpha} от hex `--success`/`--destructive`:
 * `getPropertyValue('--success-soft')` отдаёт `color-mix(...)`, который canvas не заливает.
 */
export interface OrderbookSideColors {
  /** Buy / bid / long — `var(--success)` (текст) */
  buy: string;
  /** Sell / ask / short — `var(--destructive)` (текст) */
  sell: string;
  /** Фон строк TWAP — ~13% success */
  buyBg: string;
  /** Фон строк TWAP — ~13% destructive */
  sellBg: string;
  /**
   * Мягкая заливка стакана / кластеров / таймлайна (~40%).
   * Видимее, чем buyBg, мягче сплошного buy.
   */
  buySoft: string;
  /** Мягкая заливка ask (~40%) */
  sellSoft: string;
  /** @deprecated alias для buySoft */
  buyStrong: string;
  /** @deprecated alias для sellSoft */
  sellStrong: string;
}

/** Fallback, если CSS ещё не применён (SSR / тесты). */
const FALLBACK_BUY = '#24ae64';
const FALLBACK_SELL = '#e04040';

const FALLBACK: OrderbookSideColors = {
  buy: FALLBACK_BUY,
  sell: FALLBACK_SELL,
  buyBg: withAlpha(FALLBACK_BUY, 0.13),
  sellBg: withAlpha(FALLBACK_SELL, 0.13),
  buySoft: withAlpha(FALLBACK_BUY, 0.4),
  sellSoft: withAlpha(FALLBACK_SELL, 0.4),
  buyStrong: withAlpha(FALLBACK_BUY, 0.4),
  sellStrong: withAlpha(FALLBACK_SELL, 0.4),
};

/**
 * Резолвит цвета сторон стакана из computed CSS (canvas-safe rgba).
 */
export function resolveOrderbookSideColors(el: Element | null = null): OrderbookSideColors {
  const root = el ?? (typeof document !== 'undefined' ? document.documentElement : null);
  const buy = readCssVar('--success', FALLBACK.buy, root);
  const sell = readCssVar('--destructive', FALLBACK.sell, root);
  const buySoft = canvasSafeSoft(buy, 0.4, FALLBACK.buySoft);
  const sellSoft = canvasSafeSoft(sell, 0.4, FALLBACK.sellSoft);
  return {
    buy,
    sell,
    buyBg: canvasSafeSoft(buy, 0.13, FALLBACK.buyBg),
    sellBg: canvasSafeSoft(sell, 0.13, FALLBACK.sellBg),
    buySoft,
    sellSoft,
    buyStrong: buySoft,
    sellStrong: sellSoft,
  };
}

/**
 * rgba для canvas: withAlpha от solid; если withAlpha не смог — fallback.
 */
function canvasSafeSoft(solid: string, alpha: number, fallback: string): string {
  const mixed = withAlpha(solid, alpha);
  if (mixed.startsWith('rgba(') || mixed.startsWith('rgb(')) {
    return mixed;
  }
  return fallback;
}
