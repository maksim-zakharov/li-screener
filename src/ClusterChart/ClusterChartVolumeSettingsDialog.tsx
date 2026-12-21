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
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  normalizeClusterChartVolumeColorMode,
  type ClusterChartVolumeColorMode,
} from './cluster-chart-volume-settings';

/** Значения настроек индикатора объёма. */
export interface ClusterChartVolumeSettingsValues {
  /** Цвет бара: по свечке или по дельте buy/sell */
  colorMode: ClusterChartVolumeColorMode;
}

export interface ClusterChartVolumeSettingsDialogProps {
  /** Открыта ли модалка */
  open: boolean;
  /** Смена открытия */
  onOpenChange: (open: boolean) => void;
  /** Текущие значения */
  values: ClusterChartVolumeSettingsValues;
  /** Сохранить */
  onSave: (next: ClusterChartVolumeSettingsValues) => void;
}

/**
 * Модалка настроек панели Vol: раскраска бара по свечке или по дельте объёма.
 */
export const ClusterChartVolumeSettingsDialog: React.FC<ClusterChartVolumeSettingsDialogProps> = ({
  open,
  onOpenChange,
  values,
  onSave,
}) => {
  const [draft, setDraft] = useState<ClusterChartVolumeSettingsValues>(values);

  useEffect(() => {
    if (!open) return;
    setDraft({ colorMode: values.colorMode });
  }, [open, values.colorMode]);

  const handleSave = () => {
    onSave({ colorMode: normalizeClusterChartVolumeColorMode(draft.colorMode) });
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
          <DialogTitle>Настройки объёма</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label>Цвет бара</Label>
            <RadioGroup
              value={draft.colorMode}
              onValueChange={(value) =>
                setDraft({ colorMode: normalizeClusterChartVolumeColorMode(value) })
              }
              className="gap-2"
            >
              <label className="flex cursor-pointer items-start gap-2 text-sm">
                <RadioGroupItem value="candle" id="cluster-chart-volume-color-candle" className="mt-0.5" />
                <span>
                  По свечке
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">
                    Лонг, если close ≥ open, иначе шорт
                  </span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-2 text-sm">
                <RadioGroupItem value="delta" id="cluster-chart-volume-color-delta" className="mt-0.5" />
                <span>
                  По дельте объёма
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">
                    Шорт, если продаж больше покупок; лонг — если покупок больше
                  </span>
                </span>
              </label>
            </RadioGroup>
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
