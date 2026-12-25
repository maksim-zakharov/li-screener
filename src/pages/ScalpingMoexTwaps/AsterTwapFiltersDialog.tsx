// @ts-nocheck
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@max89701/react-bybit-uikit/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Input } from '@max89701/react-bybit-uikit/input';
import { Label } from '@max89701/react-bybit-uikit/label';

export interface AsterTwapFiltersApplyPayload {
  /** Мин. объём клипа TWAP, базовый qty. 0 — без фильтра */
  minVolume: number;
  /** Мин. длительность серии, сек. 0 — без фильтра */
  minDurationSec: number;
  /** Мин. номинал size, USDT. 0 — серверный порог */
  minSizeUsdt: number;
  /** Мин. число TWAP в списке. 0 — без фильтра */
  minListTwapCount: number;
  /** Мин. оборот 24ч списка, USDT. 0 — без фильтра */
  minListTurnoverUsdt: number;
  /** Макс. оборот 24ч списка, USDT. 0 — без фильтра */
  maxListTurnoverUsdt: number;
  /** Мин. 24ч %, null — без фильтра */
  minListChangePercent: number | null;
  /** Макс. 24ч %, null — без фильтра */
  maxListChangePercent: number | null;
}

export interface AsterTwapFiltersDialogProps {
  /** Открыта ли модалка */
  open: boolean;
  /** Смена открытия */
  onOpenChange: (open: boolean) => void;
  /** Текущий мин. объём клипа */
  minVolume: number;
  /** Текущая мин. длительность, сек */
  minDurationSec: number;
  /** Текущий мин. номинал size, USDT */
  minSizeUsdt: number;
  /** Текущий мин. число TWAP в списке */
  minListTwapCount: number;
  /** Текущий мин. оборот списка, USDT */
  minListTurnoverUsdt: number;
  /** Текущий макс. оборот списка, USDT */
  maxListTurnoverUsdt: number;
  /** Текущий мин. 24ч % */
  minListChangePercent: number | null;
  /** Текущий макс. 24ч % */
  maxListChangePercent: number | null;
  /** Применить */
  onApply: (next: AsterTwapFiltersApplyPayload) => void;
}

function draftNumber(value: number): string {
  return value > 0 ? String(value) : '';
}

function draftOptionalNumber(value: number | null): string {
  return value != null && Number.isFinite(value) ? String(value) : '';
}

function parseDraft(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return 0;
  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

/** Парсит опциональное число (в т.ч. отрицательное и 0); пусто → null. */
function parseOptionalDraft(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

/**
 * Фильтры Aster TWAP и крупных сделок: один порог на все тикеры.
 */
export function AsterTwapFiltersDialog({
  open,
  onOpenChange,
  minVolume,
  minDurationSec,
  minSizeUsdt,
  minListTwapCount,
  minListTurnoverUsdt,
  maxListTurnoverUsdt,
  minListChangePercent,
  maxListChangePercent,
  onApply,
}: AsterTwapFiltersDialogProps) {
  const { t } = useTranslation();
  const [draftVolume, setDraftVolume] = useState('');
  const [draftDuration, setDraftDuration] = useState('');
  const [draftSize, setDraftSize] = useState('');
  const [draftMinTwapCount, setDraftMinTwapCount] = useState('');
  const [draftMinTurnover, setDraftMinTurnover] = useState('');
  const [draftMaxTurnover, setDraftMaxTurnover] = useState('');
  const [draftMinChange, setDraftMinChange] = useState('');
  const [draftMaxChange, setDraftMaxChange] = useState('');

  useEffect(() => {
    if (!open) return;
    setDraftVolume(draftNumber(minVolume));
    setDraftDuration(draftNumber(minDurationSec));
    setDraftSize(draftNumber(minSizeUsdt));
    setDraftMinTwapCount(draftNumber(minListTwapCount));
    setDraftMinTurnover(draftNumber(minListTurnoverUsdt));
    setDraftMaxTurnover(draftNumber(maxListTurnoverUsdt));
    setDraftMinChange(draftOptionalNumber(minListChangePercent));
    setDraftMaxChange(draftOptionalNumber(maxListChangePercent));
  }, [
    open,
    minVolume,
    minDurationSec,
    minSizeUsdt,
    minListTwapCount,
    minListTurnoverUsdt,
    maxListTurnoverUsdt,
    minListChangePercent,
    maxListChangePercent,
  ]);

  const handleApply = () => {
    onApply({
      minVolume: parseDraft(draftVolume),
      minDurationSec: parseDraft(draftDuration),
      minSizeUsdt: parseDraft(draftSize),
      minListTwapCount: parseDraft(draftMinTwapCount),
      minListTurnoverUsdt: parseDraft(draftMinTurnover),
      maxListTurnoverUsdt: parseDraft(draftMaxTurnover),
      minListChangePercent: parseOptionalDraft(draftMinChange),
      maxListChangePercent: parseOptionalDraft(draftMaxChange),
    });
    onOpenChange(false);
  };

  const handleReset = () => {
    setDraftVolume('');
    setDraftDuration('');
    setDraftSize('');
    setDraftMinTwapCount('');
    setDraftMinTurnover('');
    setDraftMaxTurnover('');
    setDraftMinChange('');
    setDraftMaxChange('');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" showCloseButton>
        <DialogHeader>
          <DialogTitle>{t('scalpingAsterTwaps.filtersTitle')}</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">{t('scalpingAsterTwaps.filtersHint')}</p>
          <label className="flex items-center gap-3">
            <span className="w-[140px] shrink-0 text-sm font-medium text-foreground">{t('scalpingAsterTwaps.minVolume')}</span>
            <div className="min-w-0 flex-1">
              <Label className="sr-only">{t('scalpingAsterTwaps.minVolume')}</Label>
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                value={draftVolume}
                onChange={(event) => setDraftVolume(event.target.value)}
                className="h-9 text-xs tabular-nums"
              />
            </div>
          </label>
          <label className="flex items-center gap-3">
            <span className="w-[140px] shrink-0 text-sm font-medium text-foreground">{t('scalpingAsterTwaps.minDuration')}</span>
            <div className="min-w-0 flex-1">
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                value={draftDuration}
                onChange={(event) => setDraftDuration(event.target.value)}
                className="h-9 text-xs tabular-nums"
              />
            </div>
            <span className="shrink-0 text-xs text-muted-foreground">{t('scalpingMoexTwaps.seconds')}</span>
          </label>
          <div className="border-t border-border pt-3">
            <p className="mb-2 text-xs text-muted-foreground">{t('scalpingAsterTwaps.filtersSizesHint')}</p>
            <label className="flex items-center gap-3">
              <span className="w-[140px] shrink-0 text-sm font-medium text-foreground">{t('scalpingAsterTwaps.minSize')}</span>
              <div className="min-w-0 flex-1">
                <Label className="sr-only">{t('scalpingAsterTwaps.minSize')}</Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="1000"
                  value={draftSize}
                  onChange={(event) => setDraftSize(event.target.value)}
                  className="h-9 text-xs tabular-nums"
                />
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">USDT</span>
            </label>
          </div>
          <div className="border-t border-border pt-3">
            <p className="mb-2 text-xs text-muted-foreground">{t('scalpingCexTwaps.filtersListHint')}</p>
            <label className="mb-2 flex items-center gap-3">
              <span className="w-[140px] shrink-0 text-sm font-medium text-foreground">{t('scalpingCexTwaps.minListTwapCount')}</span>
              <div className="min-w-0 flex-1">
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={draftMinTwapCount}
                  onChange={(event) => setDraftMinTwapCount(event.target.value)}
                  className="h-9 text-xs tabular-nums"
                />
              </div>
            </label>
            <label className="mb-2 flex items-center gap-3">
              <span className="w-[140px] shrink-0 text-sm font-medium text-foreground">{t('scalpingCexTwaps.minListChange')}</span>
              <div className="min-w-0 flex-1">
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder=""
                  title={t('scalpingCexTwaps.listChangeHint')}
                  value={draftMinChange}
                  onChange={(event) => setDraftMinChange(event.target.value)}
                  className="h-9 text-xs tabular-nums"
                />
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">%</span>
            </label>
            <label className="mb-2 flex items-center gap-3">
              <span className="w-[140px] shrink-0 text-sm font-medium text-foreground">{t('scalpingCexTwaps.maxListChange')}</span>
              <div className="min-w-0 flex-1">
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder=""
                  title={t('scalpingCexTwaps.listChangeHint')}
                  value={draftMaxChange}
                  onChange={(event) => setDraftMaxChange(event.target.value)}
                  className="h-9 text-xs tabular-nums"
                />
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">%</span>
            </label>
            <label className="mb-2 flex items-center gap-3">
              <span className="w-[140px] shrink-0 text-sm font-medium text-foreground">{t('scalpingCexTwaps.minListTurnover')}</span>
              <div className="min-w-0 flex-1">
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={draftMinTurnover}
                  onChange={(event) => setDraftMinTurnover(event.target.value)}
                  className="h-9 text-xs tabular-nums"
                />
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">USDT</span>
            </label>
            <label className="flex items-center gap-3">
              <span className="w-[140px] shrink-0 text-sm font-medium text-foreground">{t('scalpingCexTwaps.maxListTurnover')}</span>
              <div className="min-w-0 flex-1">
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={draftMaxTurnover}
                  onChange={(event) => setDraftMaxTurnover(event.target.value)}
                  className="h-9 text-xs tabular-nums"
                />
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">USDT</span>
            </label>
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
