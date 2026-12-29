import { useEffect, useRef, useState } from 'react'
import { Button } from '@max89701/react-bybit-uikit/button'
import { Checkbox, CheckboxLabel } from '@max89701/react-bybit-uikit/checkbox'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  SCALP_TWAP_COLUMNS_DEFAULT,
  type ScalpTwapColumnVisibility,
} from '@/pages/ScalpPage/scalp-twap-columns'

interface ScalpTwapColumnsDialogProps {
  /** Открыта ли модалка */
  open: boolean
  /** Смена открытия */
  onOpenChange: (open: boolean) => void
  /** Текущие колонки */
  values: ScalpTwapColumnVisibility
  /** Сохранить */
  onSave: (next: ScalpTwapColumnVisibility) => void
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
 * Настройка колонок таблицы TWAP на скальпе и в overlay-окне.
 */
export function ScalpTwapColumnsDialog({
  open,
  onOpenChange,
  values,
  onSave,
}: ScalpTwapColumnsDialogProps) {
  const [draft, setDraft] = useState<ScalpTwapColumnVisibility>(values)
  const valuesRef = useRef(values)
  valuesRef.current = values

  useEffect(() => {
    if (!open) return
    setDraft(valuesRef.current)
  }, [open])

  const handleSave = () => {
    const anyOn = Object.values(draft).some(Boolean)
    onSave(anyOn ? draft : { ...SCALP_TWAP_COLUMNS_DEFAULT })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm" showCloseButton>
        <DialogHeader>
          <DialogTitle>Колонки TWAP</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3">
          {COLUMN_OPTIONS.map((option) => (
            <label key={option.id} className="flex cursor-pointer items-start gap-2">
              <Checkbox
                checked={draft[option.id]}
                onCheckedChange={(checked) =>
                  setDraft((prev) => ({ ...prev, [option.id]: checked === true }))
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
