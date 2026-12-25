// @ts-nocheck
import React, { useEffect, useState } from 'react';
import { Button } from '@max89701/react-bybit-uikit/button';
import { Checkbox } from '@max89701/react-bybit-uikit/checkbox';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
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
  defaultMoexDetectionTickerSettings,
  MOEX_DETECTION_TELEGRAM_INTERVAL_OPTIONS,
  type MoexDetectionTelegramIntervalMs,
  type MoexDetectionTickerSettings,
} from './moex-detection-settings';

export interface MoexDetectionSettingsDialogProps {
  /** Открыта ли модалка */
  open: boolean;
  /** Смена открытия */
  onOpenChange: (open: boolean) => void;
  /** Подпись тикера */
  tickerLabel: string;
  /** Текущие настройки */
  values: MoexDetectionTickerSettings;
  /** Сохранить */
  onSave: (next: MoexDetectionTickerSettings) => void;
}

/**
 * Модалка настроек детекций (айсберг / алгос / плотность) для тикера.
 */
export const MoexDetectionSettingsDialog: React.FC<MoexDetectionSettingsDialogProps> = ({
  open,
  onOpenChange,
  tickerLabel,
  values,
  onSave,
}) => {
  const [minVisibleInput, setMinVisibleInput] = useState(String(values.icebergMinVisible));
  const [icebergNotifyTelegram, setIcebergNotifyTelegram] = useState(values.icebergNotifyTelegram);
  const [icebergTelegramIntervalMs, setIcebergTelegramIntervalMs] = useState(
    values.icebergTelegramIntervalMs,
  );
  const [iceV2MinVolumeInput, setIceV2MinVolumeInput] = useState(String(values.iceV2MinVolume));
  const [algoMinVolumeInput, setAlgoMinVolumeInput] = useState(String(values.algoMinVolume));
  const [algoMinDurationSecInput, setAlgoMinDurationSecInput] = useState(
    String(values.algoMinDurationSec),
  );
  const [algoNotifyTelegram, setAlgoNotifyTelegram] = useState(values.algoNotifyTelegram);
  const [algoTelegramIntervalMs, setAlgoTelegramIntervalMs] = useState(values.algoTelegramIntervalMs);
  const [densityMinVolumeInput, setDensityMinVolumeInput] = useState(String(values.densityMinVolume));
  const [densityNotifyTelegram, setDensityNotifyTelegram] = useState(values.densityNotifyTelegram);
  const [densityTelegramIntervalMs, setDensityTelegramIntervalMs] = useState(
    values.densityTelegramIntervalMs,
  );
  const [largeTradeMinLotsInput, setLargeTradeMinLotsInput] = useState(
    String(values.largeTradeMinLots),
  );
  const [largeTradeAggregateMsInput, setLargeTradeAggregateMsInput] = useState(
    String(values.largeTradeAggregateMs),
  );

  useEffect(() => {
    if (!open) return;
    setMinVisibleInput(String(values.icebergMinVisible));
    setIcebergNotifyTelegram(values.icebergNotifyTelegram);
    setIcebergTelegramIntervalMs(values.icebergTelegramIntervalMs);
    setIceV2MinVolumeInput(String(values.iceV2MinVolume));
    setAlgoMinVolumeInput(String(values.algoMinVolume));
    setAlgoMinDurationSecInput(String(values.algoMinDurationSec));
    setAlgoNotifyTelegram(values.algoNotifyTelegram);
    setAlgoTelegramIntervalMs(values.algoTelegramIntervalMs);
    setDensityMinVolumeInput(String(values.densityMinVolume));
    setDensityNotifyTelegram(values.densityNotifyTelegram);
    setDensityTelegramIntervalMs(values.densityTelegramIntervalMs);
    setLargeTradeMinLotsInput(String(values.largeTradeMinLots));
    setLargeTradeAggregateMsInput(String(values.largeTradeAggregateMs));
  }, [open, values]);

  const handleSave = () => {
    const defaults = defaultMoexDetectionTickerSettings();
    const icebergMinVisible = Number(minVisibleInput.replace(',', '.'));
    const iceV2MinVolume = Number(iceV2MinVolumeInput.replace(',', '.'));
    const algoMinVolume = Number(algoMinVolumeInput.replace(',', '.'));
    const algoMinDurationSec = Number(algoMinDurationSecInput.replace(',', '.'));
    const densityMinVolume = Number(densityMinVolumeInput.replace(',', '.'));
    const largeTradeMinLots = Number(largeTradeMinLotsInput.replace(',', '.'));
    const largeTradeAggregateMs = Number(largeTradeAggregateMsInput.replace(',', '.'));
    onSave({
      icebergMinVisible:
        Number.isFinite(icebergMinVisible) && icebergMinVisible >= 0
          ? icebergMinVisible
          : defaults.icebergMinVisible,
      icebergNotifyTelegram,
      icebergTelegramIntervalMs,
      iceV2MinVolume:
        Number.isFinite(iceV2MinVolume) && iceV2MinVolume >= 0
          ? iceV2MinVolume
          : defaults.iceV2MinVolume,
      algoMinVolume:
        Number.isFinite(algoMinVolume) && algoMinVolume >= 0 ? algoMinVolume : defaults.algoMinVolume,
      algoMinDurationSec:
        Number.isFinite(algoMinDurationSec) && algoMinDurationSec >= 0
          ? algoMinDurationSec
          : defaults.algoMinDurationSec,
      algoNotifyTelegram,
      algoTelegramIntervalMs,
      densityMinVolume:
        Number.isFinite(densityMinVolume) && densityMinVolume >= 0
          ? densityMinVolume
          : defaults.densityMinVolume,
      densityNotifyTelegram,
      densityTelegramIntervalMs,
      largeTradeMinLots:
        Number.isFinite(largeTradeMinLots) && largeTradeMinLots >= 0
          ? largeTradeMinLots
          : defaults.largeTradeMinLots,
      largeTradeAggregateMs:
        Number.isFinite(largeTradeAggregateMs) && largeTradeAggregateMs >= 1
          ? largeTradeAggregateMs
          : defaults.largeTradeAggregateMs,
    });
    onOpenChange(false);
  };

  const handleReset = () => {
    const defaults = defaultMoexDetectionTickerSettings();
    setMinVisibleInput(String(defaults.icebergMinVisible));
    setIcebergNotifyTelegram(defaults.icebergNotifyTelegram);
    setIcebergTelegramIntervalMs(defaults.icebergTelegramIntervalMs);
    setIceV2MinVolumeInput(String(defaults.iceV2MinVolume));
    setAlgoMinVolumeInput(String(defaults.algoMinVolume));
    setAlgoMinDurationSecInput(String(defaults.algoMinDurationSec));
    setAlgoNotifyTelegram(defaults.algoNotifyTelegram);
    setAlgoTelegramIntervalMs(defaults.algoTelegramIntervalMs);
    setDensityMinVolumeInput(String(defaults.densityMinVolume));
    setDensityNotifyTelegram(defaults.densityNotifyTelegram);
    setDensityTelegramIntervalMs(defaults.densityTelegramIntervalMs);
    setLargeTradeMinLotsInput(String(defaults.largeTradeMinLots));
    setLargeTradeAggregateMsInput(String(defaults.largeTradeAggregateMs));
  };

  const title = tickerLabel.trim()
    ? `Настройки детекций · ${tickerLabel.trim()}`
    : 'Настройки детекций';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl" showCloseButton>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogBody className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-medium text-sky-300">Айсберг</div>
              <label
                htmlFor="moex-detection-iceberg-tg"
                className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground"
              >
                <Checkbox
                  id="moex-detection-iceberg-tg"
                  checked={icebergNotifyTelegram}
                  onCheckedChange={(value) => setIcebergNotifyTelegram(value === true)}
                />
                <span>Уведомлять в ТГ</span>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex min-w-0 flex-col gap-1.5">
                <Label>Мин. видимая часть</Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={minVisibleInput}
                  onChange={(e) => setMinVisibleInput(e.target.value)}
                  className="tabular-nums"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5">
                <Label>Шаг уведомлений</Label>
                <Select
                  value={String(icebergTelegramIntervalMs)}
                  onValueChange={(value) =>
                    setIcebergTelegramIntervalMs(Number(value) as MoexDetectionTelegramIntervalMs)
                  }
                  disabled={!icebergNotifyTelegram}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Не чаще" />
                  </SelectTrigger>
                  <SelectContent>
                    {MOEX_DETECTION_TELEGRAM_INTERVAL_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={String(option.value)}>
                        не чаще {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            </div>
            <span className="text-[11px] text-muted-foreground">
              Мин. размер «шапки»/refill (лоты). Айсберг = сделки + восстановление объёма на цене. 0 —
              без порога
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-sky-400">Айс V2</div>
            <label className="flex min-w-0 flex-col gap-1.5">
              <Label>Мин. объём нового</Label>
              <Input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="100"
                value={iceV2MinVolumeInput}
                onChange={(e) => setIceV2MinVolumeInput(e.target.value)}
                className="tabular-nums"
              />
            </label>
            <span className="text-[11px] text-muted-foreground">
              Порог при появлении уровня (лоты). Реплей: Айс V2 и tape-ice на графике/панели; для
              CNYRUB_TOM не ниже 10к, CNY-фьюч / CNYRUBF — 20к. 0 — как на бэке (100).
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-medium text-amber-300">TWAP</div>
              <label
                htmlFor="moex-detection-algo-tg"
                className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground"
              >
                <Checkbox
                  id="moex-detection-algo-tg"
                  checked={algoNotifyTelegram}
                  onCheckedChange={(value) => setAlgoNotifyTelegram(value === true)}
                />
                <span>Уведомлять в ТГ</span>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex min-w-0 flex-col gap-1.5">
                <Label>Мин. объём</Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={algoMinVolumeInput}
                  onChange={(e) => setAlgoMinVolumeInput(e.target.value)}
                  className="tabular-nums"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5">
                <Label>Мин. длительность, сек</Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={algoMinDurationSecInput}
                  onChange={(e) => setAlgoMinDurationSecInput(e.target.value)}
                  className="tabular-nums"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 col-span-2 sm:col-span-1">
                <Label>Шаг уведомлений</Label>
                <Select
                  value={String(algoTelegramIntervalMs)}
                  onValueChange={(value) =>
                    setAlgoTelegramIntervalMs(Number(value) as MoexDetectionTelegramIntervalMs)
                  }
                  disabled={!algoNotifyTelegram}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Не чаще" />
                  </SelectTrigger>
                  <SelectContent>
                    {MOEX_DETECTION_TELEGRAM_INTERVAL_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={String(option.value)}>
                        не чаще {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            </div>
            <span className="text-[11px] text-muted-foreground">
              Мин. объём клипа (лоты) и длительность серии (сек, last−start). 0 — без порога
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-medium text-violet-300">Плотность</div>
              <label
                htmlFor="moex-detection-density-tg"
                className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground"
              >
                <Checkbox
                  id="moex-detection-density-tg"
                  checked={densityNotifyTelegram}
                  onCheckedChange={(value) => setDensityNotifyTelegram(value === true)}
                />
                <span>Уведомлять в ТГ</span>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex min-w-0 flex-col gap-1.5">
                <Label>Мин. объём</Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={densityMinVolumeInput}
                  onChange={(e) => setDensityMinVolumeInput(e.target.value)}
                  className="tabular-nums"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5">
                <Label>Шаг уведомлений</Label>
                <Select
                  value={String(densityTelegramIntervalMs)}
                  onValueChange={(value) =>
                    setDensityTelegramIntervalMs(Number(value) as MoexDetectionTelegramIntervalMs)
                  }
                  disabled={!densityNotifyTelegram}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Не чаще" />
                  </SelectTrigger>
                  <SelectContent>
                    {MOEX_DETECTION_TELEGRAM_INTERVAL_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={String(option.value)}>
                        не чаще {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            </div>
            <span className="text-[11px] text-muted-foreground">
              Мин. объём уровня в стакане (лоты). ≥ порога — плотность. 0 — детекция выкл.
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-emerald-300">Крупные сделки</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex min-w-0 flex-col gap-1.5">
                <Label>Мин. объём кластера</Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="100"
                  value={largeTradeMinLotsInput}
                  onChange={(e) => setLargeTradeMinLotsInput(e.target.value)}
                  className="tabular-nums"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5">
                <Label>Окно агрегации, мс</Label>
                <Input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="200"
                  value={largeTradeAggregateMsInput}
                  onChange={(e) => setLargeTradeAggregateMsInput(e.target.value)}
                  className="tabular-nums"
                />
              </label>
            </div>
            <span className="text-[11px] text-muted-foreground">
              Мин. объём кластера ленты (лоты; 0 — выкл.) и окно склейки принтов (по умолчанию
              как лента, 200 мс).
            </span>
          </div>
        </DialogBody>
        <DialogFooter className="gap-2 px-5 pb-5 sm:justify-between">
          <Button type="button" variant="ghost" size="sm" onClick={handleReset}>
            Сбросить
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Отмена
            </Button>
            <Button type="button" size="sm" onClick={handleSave}>
              Сохранить
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
