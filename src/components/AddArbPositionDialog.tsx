import { useEffect, useMemo, useState } from 'react'
import {
  ARB_PAIRS,
  arbPairLegCodes,
  resolveLegLots,
  roundLotQty,
  type ArbPair,
} from '@/arbitrages/arb-pairs'
import { formatArbNumber } from '@/arbitrages/arb-quote'
import {
  computeCompositePriceFromLegPrices,
  createArbPositionId,
  defaultLegQtys,
  normalizeArbExitPrice,
  resolvePositionSide,
  type ArbPosition,
  type ArbPositionLeg,
  type ArbPositionSide,
} from '@/arbitrages/arb-positions'
import { useMetalTripleLots } from '@/arbitrages/useMetalTripleLots'
import { Button } from '@max89701/react-bybit-uikit/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@max89701/react-bybit-uikit/input'
import { Label } from '@max89701/react-bybit-uikit/label'
import { RadioGroup, RadioGroupItem } from '@max89701/react-bybit-uikit/radio-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@max89701/react-bybit-uikit/select'

interface AddArbPositionDialogProps {
  /** Открыта */
  open: boolean
  /** Закрытие */
  onOpenChange: (open: boolean) => void
  /** Спред по умолчанию (текущий на графике) — для создания */
  defaultTicker?: string
  /** Редактируемая позиция (null/undefined = создание) */
  editingPosition?: ArbPosition | null
  /** Доступные спреды (MOEX + FXPRO / брокеры + кастом) */
  pairs: readonly ArbPair[]
  /** Сохранение (создать или обновить) */
  onSave: (position: ArbPosition) => void
}

interface LegDraft {
  /** Код ноги */
  code: string
  /** Средняя (строка инпута) */
  avgPrice: string
  /** Объём (строка инпута) */
  qty: string
}

/**
 * Модалка: создание / редактирование позиции (спред, направление, avg/объём ног).
 */
export function AddArbPositionDialog({
  open,
  onOpenChange,
  defaultTicker,
  editingPosition,
  pairs,
  onSave,
}: AddArbPositionDialogProps) {
  const isEdit = editingPosition != null
  const fallbackPair = pairs[0] ?? ARB_PAIRS[0]!
  const initialPair = useMemo(() => {
    if (editingPosition) {
      return resolvePair(editingPosition.ticker, pairs) ?? fallbackPair
    }
    return resolvePair(defaultTicker, pairs) ?? fallbackPair
  }, [defaultTicker, editingPosition, fallbackPair, pairs])

  const [ticker, setTicker] = useState(initialPair.ticker)
  const [side, setSide] = useState<ArbPositionSide>('buy')
  const [legs, setLegs] = useState<LegDraft[]>(() => buildLegDrafts(initialPair))
  const [takeProfit, setTakeProfit] = useState('')
  const [stopLoss, setStopLoss] = useState('')
  const [error, setError] = useState<string | null>(null)

  const selectedPair = useMemo(
    () => resolvePair(ticker, pairs) ?? initialPair,
    [initialPair, pairs, ticker],
  )
  const selectedCodes = useMemo(() => arbPairLegCodes(selectedPair), [selectedPair])
  const dynamicLots = useMetalTripleLots(selectedPair, selectedCodes)
  const effectivePair = useMemo(
    () => ({
      ...selectedPair,
      lotRatios: dynamicLots.lotRatios,
      defaultBaseLots: dynamicLots.defaultBaseLots,
    }),
    [dynamicLots.defaultBaseLots, dynamicLots.lotRatios, selectedPair],
  )

  useEffect(() => {
    if (!open) {
      return
    }
    if (!fallbackPair) {
      return
    }
    if (editingPosition) {
      const pair = resolvePair(editingPosition.ticker, pairs) ?? fallbackPair
      setTicker(pair.ticker)
      setSide(resolvePositionSide(editingPosition))
      setLegs(buildLegDraftsFromPosition(pair, editingPosition))
      setTakeProfit(formatExitInput(editingPosition.takeProfit))
      setStopLoss(formatExitInput(editingPosition.stopLoss))
      setError(null)
      return
    }
    const pair = resolvePair(defaultTicker, pairs) ?? fallbackPair
    setTicker(pair.ticker)
    setSide('buy')
    setLegs(buildLegDrafts(pair))
    setTakeProfit('')
    setStopLoss('')
    setError(null)
  }, [open, defaultTicker, editingPosition, fallbackPair, pairs])

  /** Для новых позиций подставляем qty после прихода LAST ED/металла. */
  useEffect(() => {
    if (!open || editingPosition != null) {
      return
    }
    if (dynamicLots.quoteCode == null || dynamicLots.quotePrice == null) {
      return
    }
    const qtys = resolveLegLots(effectivePair, effectivePair.defaultBaseLots)
    setLegs((prev) =>
      prev.map((leg, index) => ({
        ...leg,
        qty: String(qtys[index] ?? leg.qty),
      })),
    )
  }, [
    dynamicLots.quoteCode,
    dynamicLots.quotePrice,
    editingPosition,
    effectivePair,
    open,
  ])

  const onTickerChange = (nextTicker: string) => {
    setTicker(nextTicker)
    const pair = resolvePair(nextTicker, pairs)
    if (pair) {
      setLegs(buildLegDrafts(pair))
    }
    setError(null)
  }

  const onLegChange = (index: number, patch: Partial<LegDraft>) => {
    setLegs((prev) => prev.map((leg, i) => (i === index ? { ...leg, ...patch } : leg)))
  }

  const previewAvg = useMemo(() => {
    const priceByCode: Record<string, number> = {}
    for (const leg of legs) {
      const avgPrice = Number(leg.avgPrice.replace(',', '.'))
      if (!Number.isFinite(avgPrice) || avgPrice <= 0) {
        return null
      }
      priceByCode[leg.code] = avgPrice
    }
    return computeCompositePriceFromLegPrices(ticker, priceByCode)
  }, [legs, ticker])

  const onSubmit = () => {
    const pair = resolvePair(ticker, pairs)
    if (!pair) {
      setError('Выберите спред')
      return
    }
    const parsedLegs: ArbPositionLeg[] = []
    const priceByCode: Record<string, number> = {}
    for (const leg of legs) {
      const avgPrice = Number(leg.avgPrice.replace(',', '.'))
      const qty = Number(leg.qty.replace(',', '.'))
      if (!Number.isFinite(avgPrice) || avgPrice <= 0) {
        setError(`Укажите среднюю цену для ${leg.code}`)
        return
      }
      if (!Number.isFinite(qty) || qty <= 0) {
        setError(`Укажите объём для ${leg.code}`)
        return
      }
      parsedLegs.push({ code: leg.code, avgPrice, qty: roundLotQty(qty) })
      priceByCode[leg.code] = avgPrice
    }
    const avgSpread = computeCompositePriceFromLegPrices(pair.ticker, priceByCode)
    if (avgSpread == null) {
      setError('Не удалось посчитать среднюю спреда')
      return
    }
    const tp = takeProfit.trim() ? normalizeArbExitPrice(takeProfit) : null
    if (takeProfit.trim() && tp == null) {
      setError('Укажите корректную цену тейка')
      return
    }
    const sl = stopLoss.trim() ? normalizeArbExitPrice(stopLoss) : null
    if (stopLoss.trim() && sl == null) {
      setError('Укажите корректную цену стопа')
      return
    }
    onSave({
      id: editingPosition?.id ?? createArbPositionId(),
      ticker: pair.ticker,
      side,
      legs: parsedLegs,
      avgSpread,
      takeProfit: tp,
      stopLoss: sl,
      createdAt: editingPosition?.createdAt ?? Date.now(),
    })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Редактировать позицию' : 'Добавить позицию'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'Измените направление, средние, объёмы ног, тейк и стоп.'
              : 'Выберите спред, направление, средние/объёмы ног; при необходимости тейк и стоп.'}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-muted-foreground">Спред</span>
            <Select value={ticker} onValueChange={onTickerChange}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Спред" />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {pairs.map((pair) => (
                  <SelectItem key={pair.id} value={pair.ticker}>
                    {pair.ticker}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <div className="flex flex-col gap-1.5 text-sm">
            <span className="text-muted-foreground">Направление</span>
            <RadioGroup
              value={side}
              onValueChange={(value) => setSide(value === 'sell' ? 'sell' : 'buy')}
              className="flex flex-row gap-4"
            >
              <label className="flex cursor-pointer items-center gap-2">
                <RadioGroupItem value="buy" id="arb-side-buy" />
                <Label htmlFor="arb-side-buy" className="cursor-pointer font-normal">
                  Лонг
                </Label>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <RadioGroupItem value="sell" id="arb-side-sell" />
                <Label htmlFor="arb-side-sell" className="cursor-pointer font-normal">
                  Шорт
                </Label>
              </label>
            </RadioGroup>
          </div>

          <div
            className={
              legs.length >= 3
                ? 'grid grid-cols-1 gap-3 sm:grid-cols-3'
                : 'grid grid-cols-1 gap-3 sm:grid-cols-2'
            }
          >
            {legs.map((leg, index) => (
              <div key={leg.code} className="flex min-w-0 flex-col gap-1.5">
                <span className="truncate text-xs font-medium text-foreground" title={leg.code}>
                  {leg.code}
                </span>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                  Средняя
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    value={leg.avgPrice}
                    onChange={(e) => onLegChange(index, { avgPrice: e.target.value })}
                    className="h-8"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                  Объём, лот
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={leg.qty}
                    onChange={(e) => onLegChange(index, { qty: e.target.value })}
                    className="h-8"
                  />
                </label>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Средняя спреда</span>
            <span className="tabular-nums font-medium">{formatArbNumber(previewAvg, 3)}</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Тейк (TP)
              <Input
                type="number"
                inputMode="decimal"
                step="any"
                min={0}
                value={takeProfit}
                onChange={(e) => setTakeProfit(e.target.value)}
                placeholder="—"
                className="h-8"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Стоп (SL)
              <Input
                type="number"
                inputMode="decimal"
                step="any"
                min={0}
                value={stopLoss}
                onChange={(e) => setStopLoss(e.target.value)}
                placeholder="—"
                className="h-8"
              />
            </label>
          </div>

          {error ? <div className="text-sm text-[#f23645]">{error}</div> : null}
        </DialogBody>
        <DialogFooter className="px-5 pb-5">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button type="button" onClick={onSubmit}>
            {isEdit ? 'Сохранить' : 'Добавить'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function resolvePair(
  ticker: string | undefined,
  pairs: readonly ArbPair[],
): ArbPair | undefined {
  if (!ticker?.trim()) {
    return undefined
  }
  return pairs.find((pair) => pair.ticker === ticker || pair.id === ticker)
}

function buildLegDrafts(pair: ArbPair): LegDraft[] {
  const codes = arbPairLegCodes(pair)
  const qtys = defaultLegQtys(pair)
  return codes.map((code, index) => ({
    code,
    avgPrice: '',
    qty: String(qtys[index] ?? 1),
  }))
}

function buildLegDraftsFromPosition(pair: ArbPair, position: ArbPosition): LegDraft[] {
  const codes = arbPairLegCodes(pair)
  const byCode = new Map(position.legs.map((leg) => [leg.code, leg]))
  const defaults = defaultLegQtys(pair)
  return codes.map((code, index) => {
    const existing = byCode.get(code)
    return {
      code,
      avgPrice: existing ? String(existing.avgPrice) : '',
      qty: existing ? String(existing.qty) : String(defaults[index] ?? 1),
    }
  })
}

/** Строка инпута для сохранённого TP/SL. */
function formatExitInput(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value <= 0) {
    return ''
  }
  return String(value)
}
