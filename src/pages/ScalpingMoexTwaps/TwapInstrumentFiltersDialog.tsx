// @ts-nocheck
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@max89701/react-bybit-uikit/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Input } from '@max89701/react-bybit-uikit/input';
import { Label } from '@max89701/react-bybit-uikit/label';
import type { InstrumentTwapFilters } from './instrument-twap-filters';

export interface TwapInstrumentFiltersDialogProps {
  /** Открыта ли модалка */
  open: boolean;
  /** Смена открытия */
  onOpenChange: (open: boolean) => void;
  /** Тикер (для заголовка) */
  symbol: string;
  /** Текущие пороги */
  values: InstrumentTwapFilters;
  /** Показывать поле ice */
  showIce?: boolean;
  /** Подписи в USDT (CEX) вместо лотов (MOEX) */
  usdtUnits?: boolean;
  /** Применить */
  onApply: (next: InstrumentTwapFilters) => void;
}

function draftNumber(value: number): string {
  return value > 0 ? String(value) : '';
}

function parseDraft(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return 0;
  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

/**
 * Общая модалка фильтров TWAP / Sizes / Айсы для одного инструмента.
 */
export function TwapInstrumentFiltersDialog({
  open,
  onOpenChange,
  symbol,
  values,
  showIce = true,
  usdtUnits = false,
  onApply,
}: TwapInstrumentFiltersDialogProps) {
  const { t } = useTranslation();
  const [draftTwap, setDraftTwap] = useState('');
  const [draftDuration, setDraftDuration] = useState('');
  const [draftSize, setDraftSize] = useState('');
  const [draftIce, setDraftIce] = useState('');

  useEffect(() => {
    if (!open) return;
    setDraftTwap(draftNumber(values.minTwapVolume));
    setDraftDuration(draftNumber(values.minDurationSec));
    setDraftSize(draftNumber(values.minSizeVolume));
    setDraftIce(draftNumber(values.minIceVolume));
  }, [open, values]);

  const handleApply = () => {
    onApply({
      minTwapVolume: parseDraft(draftTwap),
      minDurationSec: parseDraft(draftDuration),
      minSizeVolume: parseDraft(draftSize),
      minIceVolume: showIce ? parseDraft(draftIce) : 0,
    });
    onOpenChange(false);
  };

  const handleReset = () => {
    setDraftTwap('');
    setDraftDuration('');
    setDraftSize('');
    setDraftIce('');
  };

  const titleSymbol = symbol.trim().toUpperCase() || '—';
  const twapLabel = usdtUnits
    ? t('scalpingBinanceTwaps.minVolume')
    : t('scalpingMoexTwaps.minVolume');
  const sizeLabel = usdtUnits
    ? t('scalpingBinanceTwaps.minSize')
    : t('scalpingMoexTwaps.sizeMinVolume');
  const hint = usdtUnits
    ? t('scalpingCexTwaps.instrumentFiltersHint')
    : t('scalpingMoexTwaps.instrumentFiltersHint');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" showCloseButton>
        <DialogHeader>
          <DialogTitle>
            {t('scalpingMoexTwaps.instrumentFiltersTitle', { symbol: titleSymbol })}
          </DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">{hint}</p>
          <label className="flex items-center gap-3">
            <span className="w-[140px] shrink-0 text-sm font-medium text-foreground">{twapLabel}</span>
            <div className="min-w-0 flex-1">
              <Label className="sr-only">{twapLabel}</Label>
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                value={draftTwap}
                onChange={(event) => setDraftTwap(event.target.value)}
                className="h-9 text-xs tabular-nums"
              />
            </div>
          </label>
          <label className="flex items-center gap-3">
            <span className="w-[140px] shrink-0 text-sm font-medium text-foreground">
              {t('scalpingMoexTwaps.minDuration')}
            </span>
            <div className="min-w-0 flex-1">
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                title={t('scalpingMoexTwaps.minDurationHint')}
                value={draftDuration}
                onChange={(event) => setDraftDuration(event.target.value)}
                className="h-9 text-xs tabular-nums"
              />
            </div>
            <span className="shrink-0 text-xs text-muted-foreground">{t('scalpingMoexTwaps.seconds')}</span>
          </label>
          <label className="flex items-center gap-3">
            <span className="w-[140px] shrink-0 text-sm font-medium text-foreground">{sizeLabel}</span>
            <div className="min-w-0 flex-1">
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                value={draftSize}
                onChange={(event) => setDraftSize(event.target.value)}
                className="h-9 text-xs tabular-nums"
              />
            </div>
          </label>
          {showIce ? (
            <label className="flex items-center gap-3">
              <span className="w-[140px] shrink-0 text-sm font-medium text-foreground">
                {t('scalpingMoexTwaps.iceMinVolume')}
              </span>
              <div className="min-w-0 flex-1">
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={draftIce}
                  onChange={(event) => setDraftIce(event.target.value)}
                  className="h-9 text-xs tabular-nums"
                />
              </div>
            </label>
          ) : null}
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
