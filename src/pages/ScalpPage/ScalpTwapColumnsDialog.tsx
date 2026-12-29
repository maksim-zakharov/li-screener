import { useEffect, useRef, useState } from 'react'
import { Button } from '@max89701/react-bybit-uikit/button'
import { Checkbox, CheckboxLabel } from '@max89701/react-bybit-uikit/checkbox'
import { Input } from '@max89701/react-bybit-uikit/input'
import { Label } from '@max89701/react-bybit-uikit/label'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  CLUSTER_CHART_TWAP_MAX_INTERVAL_SEC_DEFAULT,
  CLUSTER_CHART_TWAP_MAX_INTERVAL_SEC_STEP,
  CLUSTER_CHART_TWAP_MIN_INTERVAL_SEC_DEFAULT,
  CLUSTER_CHART_TWAP_MIN_INTERVAL_SEC_STEP,
  CLUSTER_CHART_TWAP_TARGET_VOLUME_DEFAULT,
} from '@/ClusterChart/cluster-chart-twap-filter'
import {
  SCALP_TWAP_COLUMNS_DEFAULT,
  type ScalpTwapColumnVisibility,
} from '@/pages/ScalpPage/scalp-twap-columns'
import {
  normalizeScalpTwapChartFilterInputs,
  type ScalpTwapChartFilterInputs,
} from '@/pages/ScalpPage/scalp-twap-filters'

/** Значения настроек окна TWAP. */
export interface ScalpTwapSettingsValues {
  /** Видимость колонок */
  columns: ScalpTwapColumnVisibility
  /** Фильтры тикера, как на кластерном графике */
  filters: ScalpTwapChartFilterInputs
}

interface ScalpTwapColumnsDialogProps {
  /** Открыта ли модалка */
  open: boolean
  /** Смена открытия */
  onOpenChange: (open: boolean) => void
  /** Тикер — подпись, фильтры хранятся по нему */
  symbol: string
  /** Текущие настройки */
  values: ScalpTwapSettingsValues
  /** Сохранить */
  onSave: (next: ScalpTwapSettingsValues) => void
}

/** Подписи чекбоксов колонок. */
const COLUMN_OPTIONS: Array<{ id: keyof ScalpTwapColumnVisibility; label: string; hint?: string }> = [
  { id: 'time', label: 'Время' },
  { id: 'qty', label: 'Объём' },
  { id: 'hits', label: 'Удары' },
  { id: 'sum', label: 'Сумма', hint: 'Сколько робот уже отбил' },
  { id: 'remaining', label: 'Сколько осталось', hint: 'Цель тикера минус сумма' },
  { id: 'eta', label: 'Время достижения цели' },
  { id: 'step', label: 'Шаг, с' },
]

/**
 * Настройки TWAP на скальпе и в overlay: фильтры кластерного графика и колонки.
 */
export function ScalpTwapColumnsDialog({
  open,
  onOpenChange,
  symbol,
  values,
  onSave,
}: ScalpTwapColumnsDialogProps) {
  const [draft, setDraft] = useState<ScalpTwapSettingsValues>(values)
  const valuesRef = useRef(values)
  valuesRef.current = values

  useEffect(() => {
    if (!open) return
    setDraft(valuesRef.current)
  }, [open])

  const handleSave = () => {
    const anyOn = Object.values(draft.columns).some(Boolean)
    onSave({
      columns: anyOn ? draft.columns : { ...SCALP_TWAP_COLUMNS_DEFAULT },
      filters: normalizeScalpTwapChartFilterInputs(draft.filters),
    })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" showCloseButton>
        <DialogHeader>
          <DialogTitle>Настройки TWAP · {symbol}</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="scalp-twap-min-interval-sec">Мин. интервал, с</Label>
            <Input
              id="scalp-twap-min-interval-sec"
              type="number"
              inputMode="decimal"
              min={0}
              step={CLUSTER_CHART_TWAP_MIN_INTERVAL_SEC_STEP}
              placeholder={CLUSTER_CHART_TWAP_MIN_INTERVAL_SEC_DEFAULT}
              value={draft.filters.minIntervalSecInput}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  filters: { ...prev.filters, minIntervalSecInput: event.target.value },
                }))
              }
            />
            <p className="text-[11px] text-muted-foreground">
              Роботы с шагом меньше порога скрываются. По умолчанию 1 с, шаг 0.1 с. 0 — без фильтра.
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="scalp-twap-max-interval-sec">Макс. интервал, с</Label>
            <Input
              id="scalp-twap-max-interval-sec"
              type="number"
              inputMode="decimal"
              min={0}
              step={CLUSTER_CHART_TWAP_MAX_INTERVAL_SEC_STEP}
              placeholder={CLUSTER_CHART_TWAP_MAX_INTERVAL_SEC_DEFAULT}
              value={draft.filters.maxIntervalSecInput}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  filters: { ...prev.filters, maxIntervalSecInput: event.target.value },
                }))
              }
            />
            <p className="text-[11px] text-muted-foreground">
              Роботы с шагом больше порога скрываются. По умолчанию 100 с, шаг 0.1 с. 0 — без фильтра.
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="scalp-twap-min-volume-per-min">Фильтр TWAP (мин. объём в минуту)</Label>
            <Input
              id="scalp-twap-min-volume-per-min"
              inputMode="decimal"
              placeholder="Без фильтра"
              value={draft.filters.minVolumePerMinInput}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  filters: { ...prev.filters, minVolumePerMinInput: event.target.value },
                }))
              }
            />
            <p className="text-[11px] text-muted-foreground">
              Объём в минуту = размер клипа × (60с / период). Ниже порога роботы скрываются. Пусто —
              без фильтра.
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="scalp-twap-target-volume">Считать TWAP до суммы</Label>
            <Input
              id="scalp-twap-target-volume"
              inputMode="decimal"
              placeholder={CLUSTER_CHART_TWAP_TARGET_VOLUME_DEFAULT}
              value={draft.filters.targetVolumeInput}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  filters: { ...prev.filters, targetVolumeInput: event.target.value },
                }))
              }
            />
            <p className="text-[11px] text-muted-foreground">
              Для текущего тикера. 0 — не считать. Иначе в колонках «сколько осталось» и «время цели»
              считается остаток. Та же настройка, что на кластерном графике.
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <Label>Колонки</Label>
            {COLUMN_OPTIONS.map((option) => (
              <label key={option.id} className="flex cursor-pointer items-start gap-2">
                <Checkbox
                  checked={draft.columns[option.id]}
                  onCheckedChange={(checked) =>
                    setDraft((prev) => ({
                      ...prev,
                      columns: { ...prev.columns, [option.id]: checked === true },
                    }))
                  }
                />
                <span className="flex min-w-0 flex-col">
                  <CheckboxLabel>{option.label}</CheckboxLabel>
                  {option.hint ? (
                    <span className="text-[11px] text-muted-foreground">{option.hint}</span>
                  ) : null}
                </span>
              </label>
            ))}
          </div>
        </DialogBody>
        <DialogFooter className="gap-2">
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
