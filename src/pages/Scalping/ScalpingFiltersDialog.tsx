// @ts-nocheck
import React from 'react';
import { Button } from '@max89701/react-bybit-uikit/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Input } from '@max89701/react-bybit-uikit/input';
import { Label } from '@max89701/react-bybit-uikit/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@max89701/react-bybit-uikit/select';
import { SCALPING_NATR_PERIOD, SCALPING_NATR_TIMEFRAMES, isScalpingNatrTimeframe, type ScalpingNatrTimeframe } from './scalping-natr';

/**
 * Значения фильтров скальпинга в модалке.
 */
export interface ScalpingFiltersDialogValues {
  /** Объём 24ч от, USDT */
  volumeMinInput: string;
  /** Объём 24ч до, USDT */
  volumeMaxInput: string;
  /** % 24ч от */
  changePercentMinInput: string;
  /** % 24ч до */
  changePercentMaxInput: string;
  /** Спред % от */
  spreadMinInput: string;
  /** Спред % до */
  spreadMaxInput: string;
  /** ТФ NATR */
  natrTf: ScalpingNatrTimeframe;
  /** NATR % от */
  natrMinInput: string;
  /** NATR % до */
  natrMaxInput: string;
  /** Оборот $ за 10 свечей ТФ от */
  windowTurnoverMinInput: string;
  /** Оборот $ за 10 свечей ТФ до */
  windowTurnoverMaxInput: string;
  /** Число сделок за 10 свечей ТФ от */
  windowTradeCountMinInput: string;
  /** Число сделок за 10 свечей ТФ до */
  windowTradeCountMaxInput: string;
  /** Макс. дней от листинга */
  listingDaysMaxInput: string;
}

interface ScalpingFiltersDialogProps {
  /** Открыта ли модалка */
  open: boolean;
  /** Смена открытия */
  onOpenChange: (open: boolean) => void;
  /** Текущие значения */
  values: ScalpingFiltersDialogValues;
  /** Частичное обновление */
  onChange: (patch: Partial<ScalpingFiltersDialogValues>) => void;
  /** Показывать фильтр дней листинга */
  showListingDaysFilter: boolean;
  /** Сброс всех полей модалки */
  onReset: () => void;
}

/**
 * Модалка фильтров списка тикеров на /scalping.
 */
export const ScalpingFiltersDialog: React.FC<ScalpingFiltersDialogProps> = ({
  open,
  onOpenChange,
  values,
  onChange,
  showListingDaysFilter,
  onReset,
}) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" showCloseButton>
        <DialogHeader>
          <DialogTitle>Фильтры</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <Label className="text-xs text-foreground">Объём 24ч от</Label>
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="USDT"
                value={values.volumeMinInput}
                onChange={(e) => onChange({ volumeMinInput: e.target.value })}
                className="h-9 text-xs tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <Label className="text-xs text-foreground">Объём 24ч до</Label>
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="USDT"
                value={values.volumeMaxInput}
                onChange={(e) => onChange({ volumeMaxInput: e.target.value })}
                className="h-9 text-xs tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <Label className="text-xs text-foreground">24% от</Label>
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="п.п."
                value={values.changePercentMinInput}
                onChange={(e) => onChange({ changePercentMinInput: e.target.value })}
                className="h-9 text-xs tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <Label className="text-xs text-foreground">24% до</Label>
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="п.п."
                value={values.changePercentMaxInput}
                onChange={(e) => onChange({ changePercentMaxInput: e.target.value })}
                className="h-9 text-xs tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <Label className="text-xs text-foreground">Спред от</Label>
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="%"
                value={values.spreadMinInput}
                onChange={(e) => onChange({ spreadMinInput: e.target.value })}
                className="h-9 text-xs tabular-nums"
                title="Минимальный спред, % от mid"
              />
            </label>
            <label className="flex flex-col gap-1">
              <Label className="text-xs text-foreground">Спред до</Label>
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="%"
                value={values.spreadMaxInput}
                onChange={(e) => onChange({ spreadMaxInput: e.target.value })}
                className="h-9 text-xs tabular-nums"
                title="Максимальный спред, % от mid"
              />
            </label>
          </div>
          <div className="space-y-3 border-t border-border/60 pt-3">
            <p className="text-xs text-foreground">
              NATR %, оборот $ и сделки по одним {SCALPING_NATR_PERIOD} свечам выбранного ТФ (при 1m окно = 10 минут)
            </p>
            <label className="flex flex-col gap-1">
              <Label className="text-xs text-foreground">Таймфрейм NATR</Label>
              <Select
                value={values.natrTf}
                onValueChange={(v) => {
                  if (!isScalpingNatrTimeframe(v)) return;
                  onChange({ natrTf: v });
                }}
              >
                <SelectTrigger className="h-9 w-full px-2" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SCALPING_NATR_TIMEFRAMES.map((item) => (
                    <SelectItem key={item.id} value={item.id} className="text-xs text-foreground">
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <Label className="text-xs text-foreground">NATR от</Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="%"
                  value={values.natrMinInput}
                  onChange={(e) => onChange({ natrMinInput: e.target.value })}
                  className="h-9 text-xs tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <Label className="text-xs text-foreground">NATR до</Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="%"
                  value={values.natrMaxInput}
                  onChange={(e) => onChange({ natrMaxInput: e.target.value })}
                  className="h-9 text-xs tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <Label className="text-xs text-foreground">Оборот $ от</Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="USDT"
                  value={values.windowTurnoverMinInput}
                  onChange={(e) => onChange({ windowTurnoverMinInput: e.target.value })}
                  className="h-9 text-xs tabular-nums"
                  title={`Суммарный оборот за ${SCALPING_NATR_PERIOD} свечей выбранного ТФ`}
                />
              </label>
              <label className="flex flex-col gap-1">
                <Label className="text-xs text-foreground">Оборот $ до</Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="USDT"
                  value={values.windowTurnoverMaxInput}
                  onChange={(e) => onChange({ windowTurnoverMaxInput: e.target.value })}
                  className="h-9 text-xs tabular-nums"
                  title={`Суммарный оборот за ${SCALPING_NATR_PERIOD} свечей выбранного ТФ`}
                />
              </label>
              <label className="flex flex-col gap-1">
                <Label className="text-xs text-foreground">Сделок от</Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="шт."
                  value={values.windowTradeCountMinInput}
                  onChange={(e) => onChange({ windowTradeCountMinInput: e.target.value })}
                  className="h-9 text-xs tabular-nums"
                  title={`Число сделок за ${SCALPING_NATR_PERIOD} свечей выбранного ТФ`}
                />
              </label>
              <label className="flex flex-col gap-1">
                <Label className="text-xs text-foreground">Сделок до</Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="шт."
                  value={values.windowTradeCountMaxInput}
                  onChange={(e) => onChange({ windowTradeCountMaxInput: e.target.value })}
                  className="h-9 text-xs tabular-nums"
                  title={`Число сделок за ${SCALPING_NATR_PERIOD} свечей выбранного ТФ`}
                />
              </label>
            </div>
          </div>
          {showListingDaysFilter && (
            <label className="flex flex-col gap-1">
              <Label className="text-xs text-foreground">Дней от листинга</Label>
              <Input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="макс."
                value={values.listingDaysMaxInput}
                onChange={(e) => onChange({ listingDaysMaxInput: e.target.value })}
                className="h-9 text-xs tabular-nums"
                title="Показать тикеры, с листинга прошло не больше указанного числа дней"
              />
            </label>
          )}
        </DialogBody>
        <DialogFooter className="px-5 pb-5">
          <Button type="button" variant="outline" size="sm" onClick={onReset}>
            Сбросить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
