// @ts-nocheck
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@max89701/react-bybit-uikit/button';
import { Input } from '@max89701/react-bybit-uikit/input';
import { Label } from '@max89701/react-bybit-uikit/label';
import {
  cifraService,
  readCifraUserCredentials,
  type ICifraAccountRow,
  type ICifraOrderRow,
  type ICifraPositionRow,
} from '@/api/common/cex/cifra/cifra.service';
import { FetchJsonError } from '@/query/fetch-json';
import { stripCifraScalpingPrefix } from './cifra-securities-search';
import { normalizeCifraApiSymbol } from '@/api/common/cex/cifra/cifra.constants';

export interface CifraScalpingTradePanelProps {
  /** Тикер вотчлиста (`CIFRA:SBER` или bare). */
  symbol: string;
  /**
   * Цена, выбранная кликом по стакану.
   * `rev` нужен, чтобы повторный клик по той же цене снова применился.
   */
  pickedPrice?: { price: number; rev: number } | null;
}

function formatNum(value: unknown, digits = 2): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('ru-RU', { maximumFractionDigits: digits });
}

function orderIdOf(row: ICifraOrderRow): number | null {
  const id = Number(row.id ?? row.order_id);
  return Number.isFinite(id) && id > 0 ? id : null;
}

function orderSymbolOf(row: ICifraOrderRow): string {
  return String(row.instr ?? row.i ?? row.ticker ?? '').trim();
}

function positionSymbolOf(row: ICifraPositionRow): string {
  return String(row.i ?? row.instr ?? '').trim();
}

/**
 * Панель торговли Цифры: баланс, позиция по тикеру, заявки, buy/sell.
 */
export const CifraScalpingTradePanel: React.FC<CifraScalpingTradePanelProps> = ({ symbol, pickedPrice = null }) => {
  const { t } = useTranslation();
  const bareSymbol = stripCifraScalpingPrefix(symbol);
  const apiSymbol = normalizeCifraApiSymbol(bareSymbol) || bareSymbol;

  const [hasKeys, setHasKeys] = useState(() => Boolean(readCifraUserCredentials()));
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<ICifraAccountRow[]>([]);
  const [positions, setPositions] = useState<ICifraPositionRow[]>([]);
  const [orders, setOrders] = useState<ICifraOrderRow[]>([]);
  const [qty, setQty] = useState('1');
  const [price, setPrice] = useState('');
  const [market, setMarket] = useState(false);
  const [margin, setMargin] = useState(false);

  useEffect(() => {
    if (!pickedPrice || !(pickedPrice.price > 0)) return;
    setPrice(String(pickedPrice.price));
    setMarket(false);
  }, [pickedPrice]);

  const refresh = useCallback(async () => {
    const creds = readCifraUserCredentials();
    setHasKeys(Boolean(creds));
    if (!creds) {
      setAccounts([]);
      setPositions([]);
      setOrders([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [portfolio, ordersResult] = await Promise.all([
        cifraService.getPortfolio(),
        cifraService.getOrders(true),
      ]);
      setAccounts(portfolio.accounts);
      setPositions(portfolio.positions);
      setOrders(ordersResult.orders);
    } catch (err) {
      const message =
        err instanceof FetchJsonError
          ? err.message
          : err instanceof Error
            ? err.message
            : t('scalpingMoex.cifraTrade.error');
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'cifraApiKey' || e.key === 'cifraApiSecret' || e.key === null) {
        void refresh();
      }
    };
    window.addEventListener('storage', onStorage);
    const timer = window.setInterval(() => {
      if (readCifraUserCredentials()) void refresh();
    }, 15_000);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.clearInterval(timer);
    };
  }, [refresh, apiSymbol]);

  const tickerPositions = positions.filter((row) => {
    const sym = positionSymbolOf(row).toUpperCase();
    return sym === apiSymbol.toUpperCase() || sym === bareSymbol.toUpperCase();
  });

  const tickerOrders = orders.filter((row) => {
    const sym = orderSymbolOf(row).toUpperCase();
    return sym === apiSymbol.toUpperCase() || sym === bareSymbol.toUpperCase();
  });

  const place = async (side: 'buy' | 'sell') => {
    const qtyNum = Number(qty.replace(',', '.'));
    const priceNum = Number(price.replace(',', '.'));
    if (!(qtyNum > 0)) {
      setError(t('scalpingMoex.cifraTrade.invalidQty'));
      return;
    }
    if (!market && !(priceNum > 0)) {
      setError(t('scalpingMoex.cifraTrade.invalidPrice'));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await cifraService.placeOrder({
        symbol: apiSymbol,
        side,
        qty: qtyNum,
        market,
        limitPrice: market ? 0 : priceNum,
        margin,
        expiry: 'day',
      });
      await refresh();
    } catch (err) {
      const message =
        err instanceof FetchJsonError
          ? err.message
          : err instanceof Error
            ? err.message
            : t('scalpingMoex.cifraTrade.error');
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const cancel = async (orderId: number) => {
    setSubmitting(true);
    setError(null);
    try {
      await cifraService.cancelOrder(orderId);
      await refresh();
    } catch (err) {
      const message =
        err instanceof FetchJsonError
          ? err.message
          : err instanceof Error
            ? err.message
            : t('scalpingMoex.cifraTrade.error');
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  if (!hasKeys) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-2 overflow-auto border-l border-border/40 bg-card/40 p-2 text-xs text-muted-foreground">
        <p>{t('scalpingMoex.cifraTrade.noKeys')}</p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-auto border-l border-border/40 bg-card/40 p-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-foreground">{t('scalpingMoex.cifraTrade.title')}</span>
        <Button type="button" variant="ghost" size="md" className="h-6 px-2 text-[10px]" onClick={() => void refresh()} disabled={loading || submitting}>
          {loading ? t('scalpingMoex.cifraTrade.refreshing') : t('scalpingMoex.cifraTrade.refresh')}
        </Button>
      </div>

      {error ? <p className="text-[11px] text-destructive">{error}</p> : null}

      <div className="space-y-1">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{t('scalpingMoex.cifraTrade.balance')}</div>
        {accounts.length === 0 ? (
          <p className="text-muted-foreground">{t('scalpingMoex.cifraTrade.emptyBalance')}</p>
        ) : (
          <ul className="space-y-0.5 tabular-nums">
            {accounts.slice(0, 6).map((row, idx) => (
              <li key={`${row.curr ?? row.i ?? 'acc'}-${idx}`} className="flex justify-between gap-2">
                <span>{String(row.curr ?? row.i ?? '—')}</span>
                <span>{formatNum(row.s ?? row.q ?? row.market_value)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-1">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{t('scalpingMoex.cifraTrade.position')}</div>
        {tickerPositions.length === 0 ? (
          <p className="text-muted-foreground">{t('scalpingMoex.cifraTrade.emptyPosition')}</p>
        ) : (
          <ul className="space-y-0.5 tabular-nums">
            {tickerPositions.map((row, idx) => (
              <li key={`${positionSymbolOf(row)}-${idx}`} className="flex justify-between gap-2">
                <span>
                  {positionSymbolOf(row)} · {formatNum(row.q, 4)}
                </span>
                <span>{formatNum(row.mkt_price ?? row.avg_price)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <div className="flex flex-col gap-0.5">
          <Label htmlFor={`cifra-qty-${apiSymbol}`} className="text-[10px]">
            {t('scalpingMoex.cifraTrade.qty')}
          </Label>
          <Input
            id={`cifra-qty-${apiSymbol}`}
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            className="h-7 text-xs"
            inputMode="decimal"
          />
        </div>
        <div className="flex flex-col gap-0.5">
          <Label htmlFor={`cifra-price-${apiSymbol}`} className="text-[10px]">
            {t('scalpingMoex.cifraTrade.price')}
          </Label>
          <Input
            id={`cifra-price-${apiSymbol}`}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="h-7 text-xs"
            inputMode="decimal"
            disabled={market}
            placeholder={market ? t('scalpingMoex.cifraTrade.market') : ''}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5 text-[11px]">
          <input type="checkbox" checked={market} onChange={(e) => setMarket(e.target.checked)} />
          {t('scalpingMoex.cifraTrade.market')}
        </label>
        <label className="flex items-center gap-1.5 text-[11px]">
          <input type="checkbox" checked={margin} onChange={(e) => setMargin(e.target.checked)} />
          {t('scalpingMoex.cifraTrade.margin')}
        </label>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <Button
          type="button"
          size="md"
          className="h-7 bg-emerald-600 text-xs hover:bg-emerald-500"
          disabled={submitting}
          onClick={() => void place('buy')}
        >
          {t('scalpingMoex.sideBuy')}
        </Button>
        <Button
          type="button"
          size="md"
          variant="destructive"
          className="h-7 text-xs"
          disabled={submitting}
          onClick={() => void place('sell')}
        >
          {t('scalpingMoex.sideSell')}
        </Button>
      </div>

      <div className="space-y-1">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{t('scalpingMoex.cifraTrade.orders')}</div>
        {tickerOrders.length === 0 ? (
          <p className="text-muted-foreground">{t('scalpingMoex.cifraTrade.emptyOrders')}</p>
        ) : (
          <ul className="space-y-1">
            {tickerOrders.slice(0, 8).map((row, idx) => {
              const id = orderIdOf(row);
              return (
                <li key={`${id ?? 'o'}-${idx}`} className="flex items-center justify-between gap-2 tabular-nums">
                  <span className="truncate">
                    #{id ?? '—'} · {formatNum(row.q ?? row.leaves_qty, 4)} @ {formatNum(row.p)}
                  </span>
                  {id != null ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="md"
                      className="h-5 px-1.5 text-[10px] text-destructive"
                      disabled={submitting}
                      onClick={() => void cancel(id)}
                    >
                      {t('scalpingMoex.cifraTrade.cancel')}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
