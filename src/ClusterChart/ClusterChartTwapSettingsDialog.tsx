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
import { normalizeClusterChartTwapMinVolumePerMinInput } from '@/ClusterChart/cluster-chart-twap-filter';

/** Значения настроек панели TWAP. */
export interface ClusterChartTwapSettingsValues {
  /** Мин. объём в минуту (пусто / 0 — без фильтра) */
  minVolumePerMinInput: string;
}

export interface ClusterChartTwapSettingsDialogProps {
  /** Открыта ли модалка */
  open: boolean;
  /** Смена открытия */
  onOpenChange: (open: boolean) => void;
  /** Текущие значения */
  values: ClusterChartTwapSettingsValues;
  /** Сохранить */
  onSave: (next: ClusterChartTwapSettingsValues) => void;
}

/**
 * Модалка настроек Gantt TWAP: фильтр по объёму в минуту.
 */
export const ClusterChartTwapSettingsDialog: React.FC<ClusterChartTwapSettingsDialogProps> = ({
  open,
  onOpenChange,
  values,
  onSave,
}) => {
  const [draft, setDraft] = useState<ClusterChartTwapSettingsValues>(values);

  useEffect(() => {
    if (!open) return;
    setDraft({ minVolumePerMinInput: values.minVolumePerMinInput });
  }, [open, values.minVolumePerMinInput]);

  const handleSave = () => {
    onSave({
      minVolumePerMinInput: normalizeClusterChartTwapMinVolumePerMinInput(draft.minVolumePerMinInput),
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
          <DialogTitle>Настройки TWAP</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cluster-chart-twap-min-volume-per-min">
              Фильтр TWAP (мин. объём в минуту)
            </Label>
            <Input
              id="cluster-chart-twap-min-volume-per-min"
              inputMode="decimal"
              placeholder="Без фильтра"
              value={draft.minVolumePerMinInput}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, minVolumePerMinInput: e.target.value }))
              }
            />
            <p className="text-[11px] text-muted-foreground">
              Объём в минуту = размер клипа × (60с / период). Ниже порога — серые. Пусто — без
              фильтра.
            </p>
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
