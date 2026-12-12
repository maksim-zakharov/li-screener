import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

/** Значения настроек кластерного графика. Параметры ленты (агрегация/формат) — в модалке ленты. */
export interface ClusterChartSettingsValues {
  /** Мин. объём ячейки (пусто / 0 — без фильтра) */
  minVolumeFilterInput: string;
  /** Крупные сделки L/S */
  largeTradesEnabled: boolean;
  /** Подсветка айсбергов в кластерах */
  icesEnabled: boolean;
  /** Мин. объём айс для подсветки (пусто — без доп. фильтра поверх детекта) */
  iceMinVolumeFilterInput: string;
  /** Айс по рынку: continuation (шорт→ask-айс / лонг→bid-айс) */
  marketIcesEnabled: boolean;
  /** Мин. объём «айс по рынку» = sweep + ice */
  marketIceMinVolumeFilterInput: string;
  /** Лента принтов справа от кластеров */
  tapeEnabled: boolean;
  /** Док позиций / HUD позиции */
  positionsEnabled: boolean;
  /** Таймлайн (тайминг) под графиком */
  timingEnabled: boolean;
}

export interface ClusterChartSettingsDialogProps {
  /** Открыта ли модалка */
  open: boolean;
  /** Смена открытия */
  onOpenChange: (open: boolean) => void;
  /** Текущие значения */
  values: ClusterChartSettingsValues;
  /** Сохранить */
  onSave: (next: ClusterChartSettingsValues) => void;
  /** Показывать тумблер крупных сделок */
  largeTradesAvailable?: boolean;
}

/**
 * Модалка настроек кластерного графика: фильтр объёма, крупные сделки, айсы, вкл. ленты.
 * Параметры ленты — {@link ClusterChartTapeSettingsDialog} (кнопка на панели ленты).
 */
export const ClusterChartSettingsDialog: React.FC<ClusterChartSettingsDialogProps> = ({
  open,
  onOpenChange,
  values,
  onSave,
  largeTradesAvailable = false,
}) => {
  const [draft, setDraft] = useState<ClusterChartSettingsValues>(values);

  useEffect(() => {
    if (!open) return;
    setDraft({
      minVolumeFilterInput: values.minVolumeFilterInput,
      largeTradesEnabled: values.largeTradesEnabled,
      icesEnabled: values.icesEnabled,
      iceMinVolumeFilterInput: values.iceMinVolumeFilterInput,
      marketIcesEnabled: values.marketIcesEnabled,
      marketIceMinVolumeFilterInput: values.marketIceMinVolumeFilterInput,
      tapeEnabled: values.tapeEnabled,
      positionsEnabled: values.positionsEnabled,
      timingEnabled: values.timingEnabled,
    });
  }, [
    open,
    values.minVolumeFilterInput,
    values.largeTradesEnabled,
    values.icesEnabled,
    values.iceMinVolumeFilterInput,
    values.marketIcesEnabled,
    values.marketIceMinVolumeFilterInput,
    values.tapeEnabled,
    values.positionsEnabled,
    values.timingEnabled,
  ]);

  const normalizePositiveVolumeInput = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    const n = Number(trimmed.replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? String(n) : '';
  };

  const handleSave = () => {
    onSave({
      minVolumeFilterInput: normalizePositiveVolumeInput(draft.minVolumeFilterInput),
      largeTradesEnabled: draft.largeTradesEnabled,
      icesEnabled: draft.icesEnabled,
      iceMinVolumeFilterInput: normalizePositiveVolumeInput(draft.iceMinVolumeFilterInput),
      marketIcesEnabled: draft.marketIcesEnabled,
      marketIceMinVolumeFilterInput: normalizePositiveVolumeInput(
        draft.marketIceMinVolumeFilterInput,
      ),
      tapeEnabled: draft.tapeEnabled,
      positionsEnabled: draft.positionsEnabled,
      timingEnabled: draft.timingEnabled,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-sm"
        showCloseButton
        onPointerDown={(e) => e.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle>Настройки кластеров</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cluster-chart-min-volume">Фильтр кластеров (мин. объём)</Label>
            <Input
              id="cluster-chart-min-volume"
              inputMode="decimal"
              placeholder="Без фильтра"
              value={draft.minVolumeFilterInput}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, minVolumeFilterInput: e.target.value }))
              }
            />
            <p className="text-[11px] text-muted-foreground">
              Ячейки с объёмом ниже порога — серые и полупрозрачные. Пусто — без фильтра.
            </p>
          </div>

          {largeTradesAvailable ? (
            <div className="flex items-start justify-between gap-3">
              <div className="grid min-w-0 flex-1 gap-1 leading-none">
                <Label
                  htmlFor="cluster-chart-large-trades"
                  className="cursor-pointer text-sm font-medium"
                >
                  Крупные сделки
                </Label>
                <span className="text-[11px] text-muted-foreground">Маркеры L/S на графике</span>
              </div>
              <Switch
                id="cluster-chart-large-trades"
                checked={draft.largeTradesEnabled}
                onCheckedChange={(checked) =>
                  setDraft((prev) => ({ ...prev, largeTradesEnabled: checked }))
                }
              />
            </div>
          ) : null}

          <div className="flex items-start justify-between gap-3">
            <div className="grid min-w-0 flex-1 gap-1 leading-none">
              <Label htmlFor="cluster-chart-ices" className="cursor-pointer text-sm font-medium">
                Отображать айсы
              </Label>
              <span className="text-[11px] text-muted-foreground">
                Подсветка айсбергов в ячейках (как в стакане); после проедания остаются
              </span>
            </div>
            <Switch
              id="cluster-chart-ices"
              checked={draft.icesEnabled}
              onCheckedChange={(checked) =>
                setDraft((prev) => ({ ...prev, icesEnabled: checked }))
              }
            />
          </div>

          {draft.icesEnabled ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cluster-chart-ice-min-volume">Фильтр айсов (мин. объём)</Label>
              <Input
                id="cluster-chart-ice-min-volume"
                inputMode="decimal"
                placeholder="Без доп. фильтра"
                value={draft.iceMinVolumeFilterInput}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, iceMinVolumeFilterInput: e.target.value }))
                }
              />
              <p className="text-[11px] text-muted-foreground">
                Подсвечивать только айсы с пиковым объёмом ≥ порога (лоты). Пусто — все
                детектированные (для CNYRUB_TOM от 10 000).
              </p>
            </div>
          ) : null}

          <div className="flex items-start justify-between gap-3">
            <div className="grid min-w-0 flex-1 gap-1 leading-none">
              <Label
                htmlFor="cluster-chart-market-ices"
                className="cursor-pointer text-sm font-medium"
              >
                Айс по рынку (+ вставки)
              </Label>
              <span className="text-[11px] text-muted-foreground">
                Continuation: шорт с диапазоном → ask-айс / лонг → bid-айс (перезаряд сразу после,
                цена айса внутри дисконта)
              </span>
            </div>
            <Switch
              id="cluster-chart-market-ices"
              checked={draft.marketIcesEnabled}
              onCheckedChange={(checked) =>
                setDraft((prev) => ({ ...prev, marketIcesEnabled: checked }))
              }
            />
          </div>

          {draft.marketIcesEnabled ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cluster-chart-market-ice-min-volume">
                Фильтр «айс по рынку» (мин. объём)
              </Label>
              <Input
                id="cluster-chart-market-ice-min-volume"
                inputMode="decimal"
                placeholder="Без доп. фильтра"
                value={draft.marketIceMinVolumeFilterInput}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    marketIceMinVolumeFilterInput: e.target.value,
                  }))
                }
              />
              <p className="text-[11px] text-muted-foreground">
                Порог по сумме: объём агрегированной сделки + пик айса. Пусто — без доп.
                фильтра.
              </p>
            </div>
          ) : null}

          <div className="flex items-start justify-between gap-3">
            <div className="grid min-w-0 flex-1 gap-1 leading-none">
              <Label
                htmlFor="cluster-chart-tape-enabled"
                className="cursor-pointer text-sm font-medium"
              >
                Лента принтов
              </Label>
              <span className="text-[11px] text-muted-foreground">
                Панель сделок справа от кластеров
              </span>
            </div>
            <Switch
              id="cluster-chart-tape-enabled"
              checked={draft.tapeEnabled}
              onCheckedChange={(checked) =>
                setDraft((prev) => ({ ...prev, tapeEnabled: checked }))
              }
            />
          </div>

          <div className="flex items-start justify-between gap-3">
            <div className="grid min-w-0 flex-1 gap-1 leading-none">
              <Label
                htmlFor="cluster-chart-positions"
                className="cursor-pointer text-sm font-medium"
              >
                Позиции
              </Label>
              <span className="text-[11px] text-muted-foreground">
                Таблица позиций / история сделок под графиком
              </span>
            </div>
            <Switch
              id="cluster-chart-positions"
              checked={draft.positionsEnabled}
              onCheckedChange={(checked) =>
                setDraft((prev) => ({ ...prev, positionsEnabled: checked }))
              }
            />
          </div>

          <div className="flex items-start justify-between gap-3">
            <div className="grid min-w-0 flex-1 gap-1 leading-none">
              <Label
                htmlFor="cluster-chart-timing"
                className="cursor-pointer text-sm font-medium"
              >
                Тайминг
              </Label>
              <span className="text-[11px] text-muted-foreground">
                Таймлайн дня и playhead под графиком
              </span>
            </div>
            <Switch
              id="cluster-chart-timing"
              checked={draft.timingEnabled}
              onCheckedChange={(checked) =>
                setDraft((prev) => ({ ...prev, timingEnabled: checked }))
              }
            />
          </div>
        </DialogBody>
        <DialogFooter className="gap-2 px-5 pb-5">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button type="button" onClick={handleSave}>
            Сохранить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
