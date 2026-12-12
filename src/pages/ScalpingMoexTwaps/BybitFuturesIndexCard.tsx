// @ts-nocheck
import React, { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  formatBybitIndexWeightPercent,
  type BybitIndexPriceComponentsSnapshot,
} from '../../api/common/cex/bybit/bybit-index-price-components';
import type { BybitFuturesTicker } from '../../api/common/cex/bybit/bybit.models';
import { useBybitFuturesIndexInfo } from './use-bybit-futures-index-info';

function formatPrice(value: string | number | undefined | null): string {
  if (value == null || value === '') {
    return '—';
  }
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    return '—';
  }
  const abs = Math.abs(n);
  const digits = abs >= 1000 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 6 : 8;
  return n.toLocaleString('ru-RU', {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  });
}

function formatFundingPercent(rate: string | undefined): string {
  if (rate == null || rate === '') {
    return '—';
  }
  const n = Number(rate);
  if (!Number.isFinite(n)) {
    return '—';
  }
  const pct = n * 100;
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(4)}%`;
}

function Metric({ label, value, valueClassName }: { label: string; value: string; valueClassName?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className={`truncate font-mono text-xs tabular-nums text-foreground ${valueClassName ?? ''}`}>{value}</span>
    </div>
  );
}

function IndexComponentsRow({ index }: { index: BybitIndexPriceComponentsSnapshot }) {
  const { t } = useTranslation();
  if (index.components.length === 0) {
    return <p className="text-xs text-muted-foreground">{t('scalpingBybitTwaps.indexEmpty')}</p>;
  }
  return (
    <div className="flex min-w-0 flex-wrap gap-1.5">
      {index.components.map((component) => (
        <div
          key={`${component.exchange}|${component.spotPair}`}
          className="flex min-w-0 items-center gap-1.5 rounded-[2px] bg-muted/40 px-2 py-1"
          title={`${component.exchange} ${component.spotPair}`}
        >
          <span className="truncate text-xs font-medium text-foreground">{component.exchange}</span>
          {component.spotPair ? (
            <span className="truncate text-[10px] text-muted-foreground">{component.spotPair}</span>
          ) : null}
          <span className="shrink-0 font-mono text-xs tabular-nums text-foreground">
            {formatBybitIndexWeightPercent(component.weight)}
          </span>
          <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
            {formatPrice(component.price)}
          </span>
        </div>
      ))}
    </div>
  );
}

function TickerMetrics({ ticker }: { ticker: BybitFuturesTicker | null }) {
  const { t } = useTranslation();
  const fundingClass =
    ticker?.fundingRate != null && Number(ticker.fundingRate) > 0
      ? 'text-success'
      : ticker?.fundingRate != null && Number(ticker.fundingRate) < 0
        ? 'text-destructive'
        : undefined;
  return (
    <div className="grid shrink-0 grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
      <Metric label={t('scalpingBybitTwaps.metricLast')} value={formatPrice(ticker?.lastPrice)} />
      <Metric label={t('scalpingBybitTwaps.metricMark')} value={formatPrice(ticker?.markPrice)} />
      <Metric label={t('scalpingBybitTwaps.metricIndex')} value={formatPrice(ticker?.indexPrice)} />
      <Metric
        label={t('scalpingBybitTwaps.metricFunding')}
        value={formatFundingPercent(ticker?.fundingRate)}
        valueClassName={fundingClass}
      />
    </div>
  );
}

/**
 * Карточка над графиком Bybit Twaps: котировки linear + доли индекса.
 */
export const BybitFuturesIndexCard = memo(function BybitFuturesIndexCard({
  symbol,
  enabled,
}: {
  /** Символ linear, например CAPUSDT */
  symbol: string;
  /** Загружать только для futures-вкладки */
  enabled: boolean;
}) {
  const { t } = useTranslation();
  const { data, loading, error } = useBybitFuturesIndexInfo(symbol, enabled);

  const title = useMemo(() => {
    const sym = (data?.symbol || symbol).trim().toUpperCase();
    return sym || t('scalpingBybitTwaps.indexTitle');
  }, [data?.symbol, symbol, t]);

  if (!enabled || !symbol.trim()) {
    return null;
  }

  return (
    <section className="flex shrink-0 flex-col gap-2 rounded-[2px] bg-card px-3 py-2">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
        <h2 className="truncate text-sm font-semibold text-foreground">{title}</h2>
        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
          {t('scalpingBybitTwaps.indexComposition')}
        </span>
      </div>
      {loading && !data ? (
        <p className="text-xs text-muted-foreground">{t('scalpingBybitTwaps.indexLoading')}</p>
      ) : null}
      {error && !data ? <p className="text-xs text-destructive">{error}</p> : null}
      {data ? (
        <>
          <TickerMetrics ticker={data.ticker} />
          {data.index ? (
            <IndexComponentsRow index={data.index} />
          ) : (
            <p className="text-xs text-muted-foreground">{t('scalpingBybitTwaps.indexEmpty')}</p>
          )}
        </>
      ) : null}
    </section>
  );
});
