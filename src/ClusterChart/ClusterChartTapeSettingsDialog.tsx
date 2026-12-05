import React, { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NumberInputWithSlider } from '@/components/ui/number-input-with-slider'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Switch } from '@/components/ui/switch'
import type { ScalpingOrderbookQtyFormat } from '@/ClusterChart/deps/Scalping/scalping-orderbook-draw'
import {
  CLUSTER_CHART_TAPE_AGGREGATE_STEP_MS,
  CLUSTER_CHART_TAPE_DEFAULT_AGGREGATE_MS,
  CLUSTER_CHART_TAPE_DEFAULT_HIDE_FILTERED,
  CLUSTER_CHART_TAPE_MAX_AGGREGATE_MS,
  CLUSTER_CHART_TAPE_MIN_AGGREGATE_MS,
  normalizeClusterChartTapeAggregateMs,
  normalizeClusterChartTapeHideFiltered,
  normalizeClusterChartTapeMinVolumeInput,
  normalizeClusterChartTapeQtyFormat,
} from './cluster-chart-tape-settings'

/** Значения настроек ленты принтов (вкл/выкл — в настройках графика). */
export interface ClusterChartTapeSettingsValues {
  /** Агрегация тиков, мс */
  tapeAggregateMs: number
  /** Формат объёма */
  tapeQtyFormat: ScalpingOrderbookQtyFormat
  /** Показывать объём тиков от (пусто — без порога) */
  tapeMinVolumeFilterInput: string
  /** Скрывать тики ниже порога (иначе — кружок/овал без цифр) */
  tapeHideFilteredTicks: boolean
}

export interface ClusterChartTapeSettingsDialogProps {
  /** Открыта ли модалка */
  open: boolean
  /** Смена открытия */
  onOpenChange: (open: boolean) => void
  /** Текущие значения */
  values: ClusterChartTapeSettingsValues
  /** Сохранить */
  onSave: (next: ClusterChartTapeSettingsValues) => void
}

/**
 * Модалка параметров ленты (как вкладка «Тики» в скальперском стакане).
 * Включение ленты — в {@link ClusterChartSettingsDialog}.
 */
export const ClusterChartTapeSettingsDialog: React.FC<ClusterChartTapeSettingsDialogProps> = ({
  open,
  onOpenChange,
  values,
  onSave,
}) => {
  const [draft, setDraft] = useState<ClusterChartTapeSettingsValues>(values)

  useEffect(() => {
    if (!open) return
    setDraft({
      tapeAggregateMs: values.tapeAggregateMs,
      tapeQtyFormat: values.tapeQtyFormat,
      tapeMinVolumeFilterInput: values.tapeMinVolumeFilterInput,
      tapeHideFilteredTicks: values.tapeHideFilteredTicks,
    })
  }, [
    open,
    values.tapeAggregateMs,
    values.tapeQtyFormat,
    values.tapeMinVolumeFilterInput,
    values.tapeHideFilteredTicks,
  ])

  const handleSave = () => {
    onSave({
      tapeAggregateMs: normalizeClusterChartTapeAggregateMs(draft.tapeAggregateMs),
      tapeQtyFormat: normalizeClusterChartTapeQtyFormat(draft.tapeQtyFormat),
      tapeMinVolumeFilterInput: normalizeClusterChartTapeMinVolumeInput(
        draft.tapeMinVolumeFilterInput,
      ),
      tapeHideFilteredTicks: normalizeClusterChartTapeHideFiltered(
        draft.tapeHideFilteredTicks,
        CLUSTER_CHART_TAPE_DEFAULT_HIDE_FILTERED,
      ),
    })
    onOpenChange(false)
  }

  const onTapeQtyFormatChange = (value: string) => {
    const format = value as ScalpingOrderbookQtyFormat
    if (format !== 'compact' && format !== 'exact') return
    setDraft((prev) => ({ ...prev, tapeQtyFormat: format }))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-sm"
        showCloseButton
        onPointerDown={(e) => e.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle>Настройки ленты</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cluster-tape-min-volume">Показывать объём тиков от</Label>
            <Input
              id="cluster-tape-min-volume"
              inputMode="decimal"
              placeholder="0"
              value={draft.tapeMinVolumeFilterInput}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  tapeMinVolumeFilterInput: e.target.value,
                }))
              }
            />
            <p className="text-[11px] text-muted-foreground">
              0 / пусто — без порога; значение в лотах
            </p>
          </div>

          <div className="flex items-start justify-between gap-3">
            <div className="grid min-w-0 flex-1 gap-1 leading-none">
              <Label
                htmlFor="cluster-tape-hide-filtered"
                className="cursor-pointer text-sm font-medium"
              >
                Скрывать отфильтрованные тики
              </Label>
              <span className="text-[11px] text-muted-foreground">
                Выкл. — кружки/овалы обычного размера без цифр
              </span>
            </div>
            <Switch
              id="cluster-tape-hide-filtered"
              checked={draft.tapeHideFilteredTicks}
              onCheckedChange={(checked) =>
                setDraft((prev) => ({ ...prev, tapeHideFilteredTicks: checked }))
              }
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="cluster-tape-aggregate" className="text-sm">
                Агрегация тиков, мс
              </Label>
              <span className="text-xs tabular-nums text-muted-foreground">
                {draft.tapeAggregateMs} мс
              </span>
            </div>
            <NumberInputWithSlider
              id="cluster-tape-aggregate"
              min={CLUSTER_CHART_TAPE_MIN_AGGREGATE_MS}
              max={CLUSTER_CHART_TAPE_MAX_AGGREGATE_MS}
              step={CLUSTER_CHART_TAPE_AGGREGATE_STEP_MS}
              value={draft.tapeAggregateMs}
              onValueChange={(next) =>
                setDraft((prev) => ({
                  ...prev,
                  tapeAggregateMs: normalizeClusterChartTapeAggregateMs(next),
                }))
              }
              placeholder={String(CLUSTER_CHART_TAPE_DEFAULT_AGGREGATE_MS)}
            />
            <p className="text-[11px] text-muted-foreground">
              Окно склейки сделок одной стороны в шарик. 0 — без агрегации; шаг{' '}
              {CLUSTER_CHART_TAPE_AGGREGATE_STEP_MS} мс (по умолчанию{' '}
              {CLUSTER_CHART_TAPE_DEFAULT_AGGREGATE_MS} мс)
            </p>
          </div>

          <div className="space-y-2">
            <Label className="text-sm">Формат объёма в ленте</Label>
            <RadioGroup
              value={draft.tapeQtyFormat}
              onValueChange={onTapeQtyFormatChange}
              className="gap-2"
            >
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <RadioGroupItem value="compact" id="cluster-tape-qty-compact" />
                <span>Compact (1.5K)</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <RadioGroupItem value="exact" id="cluster-tape-qty-exact" />
                <span>Точный (1500)</span>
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
  )
}
