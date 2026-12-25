// @ts-nocheck
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@max89701/react-bybit-uikit/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Input } from '@max89701/react-bybit-uikit/input';
import { SCALPING_TWAP_SYMBOLS } from './twap-chart-algos';
import { CHART_ICE_BACKEND_SYMBOLS } from '../../components/TWChart/modules/chart-ice-constants/chart-ice-constants';
import {
  emptyIceMinVolumes,
  emptySizeMinVolumes,
  emptyTwapMinVolumes,
  serverIceMinVolume,
  serverSizeMinVolume,
  sortTwapFilterSymbols,
  type IceMinVolumeBySymbol,
  type SizeMinVolumeBySymbol,
  type TwapMinVolumeBySymbol,
} from './twap-filters';

/** Тикеры фильтра: TWAP/sizes, по алфавиту. */
const FILTER_SYMBOLS = sortTwapFilterSymbols(SCALPING_TWAP_SYMBOLS);

/** Тикеры, по которым есть серверный ice. */
const ICE_SYMBOL_SET = new Set<string>(CHART_ICE_BACKEND_SYMBOLS);

const FILTER_GRID = 'grid grid-cols-[9.5rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-2';

export interface TwapFiltersApplyPayload {
  /** Мин. объём клипа TWAP по символу */
  minVolumeBySymbol: TwapMinVolumeBySymbol;
  /** Мин. длительность серии, сек (0 = без фильтра) */
  minDurationSec: number;
  /** Мин. объём size по символу (0 = серверный порог) */
  sizeMinVolumeBySymbol: SizeMinVolumeBySymbol;
  /** Мин. объём ice по символу (0 = серверный порог тикера) */
  iceMinVolumeBySymbol: IceMinVolumeBySymbol;
}

export interface TwapFiltersDialogProps {
  /** Открыта ли модалка */
  open: boolean;
  /** Смена открытия */
  onOpenChange: (open: boolean) => void;
  /** Текущие пороги объёма TWAP */
  values: TwapMinVolumeBySymbol;
  /** Текущая мин. длительность, сек */
  minDurationSec: number;
  /** Текущие пороги sizes */
  sizeMinVolumes: SizeMinVolumeBySymbol;
  /** Текущие пороги ice */
  iceMinVolumes: IceMinVolumeBySymbol;
  /** Применить */
  onApply: (next: TwapFiltersApplyPayload) => void;
}

/**
 * Модалка фильтров TWAP + Айсы + Sizes.
 */
export function TwapFiltersDialog({
  open,
  onOpenChange,
  values,
  minDurationSec,
  sizeMinVolumes,
  iceMinVolumes,
  onApply,
}: TwapFiltersDialogProps) {
  const { t } = useTranslation();
  const [draftInputs, setDraftInputs] = useState<Record<string, string>>({});
  const [draftSizeInputs, setDraftSizeInputs] = useState<Record<string, string>>({});
  const [draftIceInputs, setDraftIceInputs] = useState<Record<string, string>>({});
  const [draftDuration, setDraftDuration] = useState('');

  useEffect(() => {
    if (!open) return;
    const next: Record<string, string> = {};
    const nextSizes: Record<string, string> = {};
    for (const symbol of FILTER_SYMBOLS) {
      const min = values[symbol] ?? 0;
      next[symbol] = min > 0 ? String(min) : '';
      const sizeMin = sizeMinVolumes[symbol] ?? 0;
      nextSizes[symbol] = sizeMin > 0 ? String(sizeMin) : '';
    }
    const nextIce: Record<string, string> = {};
    for (const symbol of CHART_ICE_BACKEND_SYMBOLS) {
      const iceMin = iceMinVolumes[symbol] ?? 0;
      nextIce[symbol] = iceMin > 0 ? String(iceMin) : '';
    }
    setDraftInputs(next);
    setDraftSizeInputs(nextSizes);
    setDraftIceInputs(nextIce);
    setDraftDuration(minDurationSec > 0 ? String(minDurationSec) : '');
  }, [open, values, minDurationSec, sizeMinVolumes, iceMinVolumes]);

  const handleApply = () => {
    const nextVolumes = emptyTwapMinVolumes();
    const nextSizeVolumes = emptySizeMinVolumes();
    for (const symbol of FILTER_SYMBOLS) {
      const raw = (draftInputs[symbol] ?? '').trim().replace(',', '.');
      if (!raw) {
        nextVolumes[symbol] = 0;
      } else {
        const num = Number(raw);
        nextVolumes[symbol] = Number.isFinite(num) && num > 0 ? num : 0;
      }
      const sizeRaw = (draftSizeInputs[symbol] ?? '').trim().replace(',', '.');
      if (!sizeRaw) {
        nextSizeVolumes[symbol] = 0;
      } else {
        const num = Number(sizeRaw);
        nextSizeVolumes[symbol] = Number.isFinite(num) && num > 0 ? num : 0;
      }
    }
    const nextIceVolumes = emptyIceMinVolumes();
    for (const symbol of CHART_ICE_BACKEND_SYMBOLS) {
      const iceRaw = (draftIceInputs[symbol] ?? '').trim().replace(',', '.');
      if (!iceRaw) {
        nextIceVolumes[symbol] = 0;
      } else {
        const num = Number(iceRaw);
        nextIceVolumes[symbol] = Number.isFinite(num) && num > 0 ? Math.floor(num) : 0;
      }
    }
    const durationRaw = draftDuration.trim().replace(',', '.');
    const durationNum = durationRaw ? Number(durationRaw) : 0;
    onApply({
      minVolumeBySymbol: nextVolumes,
      minDurationSec: Number.isFinite(durationNum) && durationNum > 0 ? durationNum : 0,
      sizeMinVolumeBySymbol: nextSizeVolumes,
      iceMinVolumeBySymbol: nextIceVolumes,
    });
    onOpenChange(false);
  };

  const handleReset = () => {
    const empty: Record<string, string> = {};
    for (const symbol of FILTER_SYMBOLS) {
      empty[symbol] = '';
    }
    const emptyIce: Record<string, string> = {};
    for (const symbol of CHART_ICE_BACKEND_SYMBOLS) {
      emptyIce[symbol] = '';
    }
    setDraftInputs(empty);
    setDraftSizeInputs({ ...empty });
    setDraftIceInputs(emptyIce);
    setDraftDuration('');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl" showCloseButton>
        <DialogHeader>
          <DialogTitle>{t('scalpingMoexTwaps.filtersTitle')}</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex max-h-[70vh] flex-col gap-3 overflow-y-auto">
          <p className="text-xs text-muted-foreground">{t('scalpingMoexTwaps.filtersHint')}</p>
          <label className="flex items-center gap-3">
            <span className="w-[9.5rem] shrink-0 text-sm font-medium text-foreground">{t('scalpingMoexTwaps.minDuration')}</span>
            <div className="min-w-0 max-w-[8rem] flex-1">
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                title={t('scalpingMoexTwaps.minDurationHint')}
                value={draftDuration}
                onChange={(e) => setDraftDuration(e.target.value)}
                className="h-9 text-xs tabular-nums"
              />
            </div>
            <span className="shrink-0 text-xs text-muted-foreground">{t('scalpingMoexTwaps.seconds')}</span>
          </label>
          <div className={`${FILTER_GRID} gap-y-1.5`}>
            <span className="sticky top-0 z-10 bg-[var(--menu-background)]" />
            <span
              className="sticky top-0 z-10 bg-[var(--menu-background)] pb-1 text-xs font-medium text-foreground"
              title={t('scalpingMoexTwaps.filtersIcesHint')}
            >
              {t('scalpingMoexTwaps.filtersColIce')}
            </span>
            <span
              className="sticky top-0 z-10 bg-[var(--menu-background)] pb-1 text-xs font-medium text-foreground"
              title={t('scalpingMoexTwaps.filtersHint')}
            >
              {t('scalpingMoexTwaps.filtersColTwap')}
            </span>
            <span
              className="sticky top-0 z-10 bg-[var(--menu-background)] pb-1 text-xs font-medium text-foreground"
              title={t('scalpingMoexTwaps.filtersSizesHint')}
            >
              {t('scalpingMoexTwaps.filtersColSizes')}
            </span>
            {FILTER_SYMBOLS.map((symbol) => {
              const iceEnabled = ICE_SYMBOL_SET.has(symbol);
              return (
                <React.Fragment key={symbol}>
                  <span className="truncate text-sm font-medium tabular-nums text-foreground" title={symbol}>
                    {symbol}
                  </span>
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    disabled={!iceEnabled}
                    title={iceEnabled ? t('scalpingMoexTwaps.filtersIcesHint') : t('scalpingMoexTwaps.filtersIceUnavailable')}
                    aria-label={`${symbol} ${t('scalpingMoexTwaps.filtersColIce')}`}
                    placeholder={iceEnabled ? String(serverIceMinVolume(symbol)) : '—'}
                    value={iceEnabled ? (draftIceInputs[symbol] ?? '') : ''}
                    onChange={(e) =>
                      setDraftIceInputs((prev) => ({
                        ...prev,
                        [symbol]: e.target.value,
                      }))
                    }
                    className="h-8 text-xs tabular-nums"
                  />
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    title={t('scalpingMoexTwaps.filtersHint')}
                    aria-label={`${symbol} ${t('scalpingMoexTwaps.filtersColTwap')}`}
                    placeholder="0"
                    value={draftInputs[symbol] ?? ''}
                    onChange={(e) =>
                      setDraftInputs((prev) => ({
                        ...prev,
                        [symbol]: e.target.value,
                      }))
                    }
                    className="h-8 text-xs tabular-nums"
                  />
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    title={t('scalpingMoexTwaps.filtersSizesHint')}
                    aria-label={`${symbol} ${t('scalpingMoexTwaps.filtersColSizes')}`}
                    placeholder={String(serverSizeMinVolume(symbol))}
                    value={draftSizeInputs[symbol] ?? ''}
                    onChange={(e) =>
                      setDraftSizeInputs((prev) => ({
                        ...prev,
                        [symbol]: e.target.value,
                      }))
                    }
                    className="h-8 text-xs tabular-nums"
                  />
                </React.Fragment>
              );
            })}
          </div>
        </DialogBody>
        <DialogFooter className="gap-2 border-t px-5 py-4 sm:justify-between">
          <Button type="button" variant="outline" size="sm" onClick={handleReset}>
            {t('scalpingMoexTwaps.filtersReset')}
          </Button>
          <Button type="button" size="sm" onClick={handleApply}>
            {t('scalpingMoexTwaps.filtersApply')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
