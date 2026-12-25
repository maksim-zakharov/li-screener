// @ts-nocheck
import React, { useEffect, useState } from 'react';
import { Button } from '@max89701/react-bybit-uikit/button';
import { Checkbox } from '@max89701/react-bybit-uikit/checkbox';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '@max89701/react-bybit-uikit/input';
import { Label } from '@max89701/react-bybit-uikit/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@max89701/react-bybit-uikit/select';
import {
  CHART_ATR_PERIOD_MAX,
  CHART_ATR_PERIOD_MIN,
  CHART_ATR_RESOLUTION_OPTIONS,
  DEFAULT_CHART_ATR_PERIOD,
  DEFAULT_CHART_ATR_RESOLUTION,
  isChartAtrResolution,
  normalizeChartAtrPeriod,
  type ChartAtrResolution,
} from '../../components/TWChart/modules/chart-atr/chart-atr';
import {
  getChartAtrTickerSetting,
  useChartAtrSettingsStore,
} from '../../components/TWChart/modules/chart-atr-settings/chart-atr-settings';
import { cn } from '../../lib/utils';

export interface ReplayAtrDialogProps {
  /** Открыта */
  open: boolean;
  /** Закрытие */
  onOpenChange: (open: boolean) => void;
  /** Тикер реплея */
  symbol: string;
}

/**
 * Модалка ATR: включение, ТФ и период (по умолчанию день / 14).
 */
export const ReplayAtrDialog: React.FC<ReplayAtrDialogProps> = ({
  open,
  onOpenChange,
  symbol,
}) => {
  const byTicker = useChartAtrSettingsStore((state) => state.byTicker);
  const patchAtrSetting = useChartAtrSettingsStore((state) => state.patchAtrSetting);
  const setting = getChartAtrTickerSetting(byTicker, symbol);

  const [enabled, setEnabled] = useState(setting.enabled);
  const [resolution, setResolution] = useState<ChartAtrResolution>(setting.resolution);
  const [periodInput, setPeriodInput] = useState(String(setting.period));

  useEffect(() => {
    if (!open) return;
    const next = getChartAtrTickerSetting(
      useChartAtrSettingsStore.getState().byTicker,
      symbol,
    );
    setEnabled(next.enabled);
    setResolution(next.resolution);
    setPeriodInput(String(next.period || DEFAULT_CHART_ATR_PERIOD));
  }, [open, symbol]);

  const onSave = () => {
    if (!symbol.trim()) {
      onOpenChange(false);
      return;
    }
    const period = normalizeChartAtrPeriod(periodInput);
    patchAtrSetting(symbol, {
      enabled,
      resolution: isChartAtrResolution(resolution) ? resolution : DEFAULT_CHART_ATR_RESOLUTION,
      period: period > 0 ? period : DEFAULT_CHART_ATR_PERIOD,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" showCloseButton>
        <DialogHeader>
          <DialogTitle>ATR{symbol ? ` · ${symbol}` : ''}</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4 px-4 py-3 sm:px-6">
          <div className="flex items-start gap-2">
            <Checkbox
              id="replay-atr-enabled"
              checked={enabled}
              onCheckedChange={(checked) => setEnabled(checked === true)}
            />
            <div className="grid gap-1 leading-none">
              <Label htmlFor="replay-atr-enabled" className="cursor-pointer font-medium">
                Показывать ATR
              </Label>
              <p className="text-xs text-muted-foreground">
                Бейдж справа сверху: ATR за период и сколько % ATR пройдено за день от открытия
                (к цене у playhead).
              </p>
            </div>
          </div>

          <div className={cn('grid grid-cols-2 gap-3', !enabled && 'pointer-events-none opacity-50')}>
            <div className="space-y-1.5">
              <Label htmlFor="replay-atr-resolution">Таймфрейм</Label>
              <Select
                value={resolution}
                disabled={!enabled}
                onValueChange={(value) => {
                  if (isChartAtrResolution(value)) setResolution(value);
                }}
              >
                <SelectTrigger id="replay-atr-resolution" className="w-full" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHART_ATR_RESOLUTION_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="replay-atr-period">Баров (дней при ТФ «День»)</Label>
              <Input
                id="replay-atr-period"
                type="number"
                min={CHART_ATR_PERIOD_MIN}
                max={CHART_ATR_PERIOD_MAX}
                step={1}
                disabled={!enabled}
                value={periodInput}
                onChange={(e) => setPeriodInput(e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            По умолчанию: день, {DEFAULT_CHART_ATR_PERIOD} баров — классический ATR(14).
          </p>
        </DialogBody>
        <DialogFooter className="gap-2 px-4 py-3 sm:px-6">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button type="button" onClick={onSave}>
            Сохранить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
