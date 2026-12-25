import { useState } from 'react'
import {
  type ArbCategoryId,
  type ArbForexAvailability,
  type ArbSourceId,
  type ArbSpreadTypeId,
} from '@/arbitrages/arb-pairs'
import {
  loadArbSiTwapEnabled,
  saveArbSiTwapEnabled,
} from '@/arbitrages/arb-si-twap-settings'
import { Button } from '@max89701/react-bybit-uikit/button'
import { Checkbox, CheckboxLabel } from '@max89701/react-bybit-uikit/checkbox'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Иконки источников. */
const SOURCE_ICON: Partial<Record<ArbSourceId, string>> = {
  moex: 'https://s3-symbol-logo.tradingview.com/moscow-exchange--big.svg',
  hl: 'https://s2.coinmarketcap.com/static/img/coins/64x64/32196.png',
  bn: 'https://s2.coinmarketcap.com/static/img/exchanges/64x64/270.png',
  aster: 'https://s2.coinmarketcap.com/static/img/coins/64x64/36341.png',
  bybit: 'https://s2.coinmarketcap.com/static/img/exchanges/64x64/521.png',
  bybitfx: 'https://s2.coinmarketcap.com/static/img/exchanges/64x64/521.png',
  gate: 'https://s2.coinmarketcap.com/static/img/exchanges/64x64/302.png',
}

/** Порядок и подписи источников. */
const SOURCE_OPTIONS: { id: ArbSourceId; label: string; broker?: boolean }[] = [
  { id: 'moex', label: 'MOEX' },
  { id: 'bn', label: 'Binance' },
  { id: 'aster', label: 'Aster' },
  { id: 'bybit', label: 'Bybit' },
  { id: 'gate', label: 'Gate' },
  { id: 'hl', label: 'Hyperliquid' },
  { id: 'fxpro', label: 'FXPRO', broker: true },
  { id: 'alfafx', label: 'AlfaFX', broker: true },
  { id: 'bcsfx', label: 'BCSFX', broker: true },
  { id: 'vantage', label: 'Vantage', broker: true },
  { id: 'gerchik', label: 'Gerchik', broker: true },
  { id: 'bybitfx', label: 'BybitFX', broker: true },
]

/** Категории спредов. */
const CATEGORY_OPTIONS: { id: ArbCategoryId; label: string }[] = [
  { id: 'currency', label: 'Валюта' },
  { id: 'metals', label: 'Металлы' },
  { id: 'commodities', label: 'Сырье' },
  { id: 'moexStocks', label: 'MOEX Акции' },
  { id: 'usStocks', label: 'US Акции' },
  { id: 'crypto', label: 'Crypto' },
]

/** Типы спреда. */
const SPREAD_TYPE_OPTIONS: {
  id: ArbSpreadTypeId
  label: string
  hint: string
}[] = [
  { id: 'calendar', label: 'Календарный', hint: '12.26 / 3.27' },
  { id: 'quarterly', label: 'Квартальный', hint: '12.26 / RUBF' },
  { id: 'directional', label: 'Направленный', hint: 'SI / CNY' },
  { id: 'triple', label: 'Тройник', hint: '3 тикера' },
  { id: 'hedge', label: 'Хедж', hint: 'MOEX / FX / CEX' },
]

interface ArbListSettingsDialogProps {
  /** Открыта */
  open: boolean
  /** Закрытие */
  onOpenChange: (open: boolean) => void
  /** Включённые источники */
  sources: ReadonlySet<ArbSourceId>
  /** Включённые категории */
  categories: ReadonlySet<ArbCategoryId>
  /** Включённые типы спреда */
  spreadTypes: ReadonlySet<ArbSpreadTypeId>
  /** Смена источников */
  onSourcesChange: (sources: Set<ArbSourceId>) => void
  /** Смена категорий */
  onCategoriesChange: (categories: Set<ArbCategoryId>) => void
  /** Смена типов спреда */
  onSpreadTypesChange: (spreadTypes: Set<ArbSpreadTypeId>) => void
  /** Доступность брокеров */
  availability: ArbForexAvailability
}

/**
 * Модалка настроек списка арбитражей: источники + категории + тип спреда.
 */
export function ArbListSettingsDialog({
  open,
  onOpenChange,
  sources,
  categories,
  spreadTypes,
  onSourcesChange,
  onCategoriesChange,
  onSpreadTypesChange,
  availability,
}: ArbListSettingsDialogProps) {
  const visibleSources = SOURCE_OPTIONS.filter((opt) => {
    if (opt.id === 'fxpro') return availability.fxpro
    if (opt.id === 'alfafx') return availability.alfafx
    if (opt.id === 'bcsfx') return availability.bcsfx
    if (opt.id === 'vantage') return availability.vantage
    if (opt.id === 'gerchik') return availability.gerchik
    if (opt.id === 'bybitfx') return availability.bybitfx
    return true
  })
  const visibleSpreadTypes = SPREAD_TYPE_OPTIONS

  const toggleSource = (id: ArbSourceId) => {
    const next = new Set(sources)
    if (next.has(id)) {
      if (next.size <= 1) {
        return
      }
      next.delete(id)
    } else {
      next.add(id)
    }
    onSourcesChange(next)
  }

  const toggleCategory = (id: ArbCategoryId) => {
    const next = new Set(categories)
    if (next.has(id)) {
      if (next.size <= 1) {
        return
      }
      next.delete(id)
    } else {
      next.add(id)
    }
    onCategoriesChange(next)
  }

  const showSiTwap = isTauriShell()
  const [siTwapEnabled, setSiTwapEnabled] = useState(() => loadArbSiTwapEnabled())

  const toggleSiTwap = () => {
    const next = !siTwapEnabled
    setSiTwapEnabled(next)
    saveArbSiTwapEnabled(next)
  }

  const toggleSpreadType = (id: ArbSpreadTypeId) => {
    const next = new Set(spreadTypes)
    if (next.has(id)) {
      if (next.size <= 1) {
        return
      }
      next.delete(id)
    } else {
      next.add(id)
    }
    onSpreadTypesChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl" showCloseButton>
        <DialogHeader>
          <DialogTitle>Настройки списка</DialogTitle>
          <DialogDescription>
            Источники, категории и тип спреда. По умолчанию — MOEX, Валюта/Металлы/Сырье и все типы.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-5 px-4 pb-4 sm:px-6 sm:pb-6">
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-foreground">Источники</h3>
            <p className="text-xs text-muted-foreground">Биржи и брокеры</p>
            <div className="grid grid-cols-3 gap-x-2 gap-y-1">
              {visibleSources.map((opt) => {
                const checked = sources.has(opt.id)
                const iconSrc = SOURCE_ICON[opt.id]
                return (
                  <CheckboxLabel
                    key={opt.id}
                    className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-1 py-1.5 hover:bg-muted/50"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggleSource(opt.id)}
                      aria-label={opt.label}
                    />
                    {iconSrc ? (
                      <img src={iconSrc} alt="" className="size-4 shrink-0 rounded-full" />
                    ) : null}
                    <span className="truncate text-sm">{opt.label}</span>
                  </CheckboxLabel>
                )
              })}
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-foreground">Категории</h3>
            <div className="grid grid-cols-3 gap-x-2 gap-y-1">
              {CATEGORY_OPTIONS.map((opt) => {
                const checked = categories.has(opt.id)
                return (
                  <CheckboxLabel
                    key={opt.id}
                    className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-1 py-1.5 hover:bg-muted/50"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggleCategory(opt.id)}
                      aria-label={opt.label}
                    />
                    <span className="truncate text-sm">{opt.label}</span>
                  </CheckboxLabel>
                )
              })}
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-foreground">Тип спреда</h3>
            <div className="grid grid-cols-3 gap-x-2 gap-y-1">
              {visibleSpreadTypes.map((opt) => {
                const checked = spreadTypes.has(opt.id)
                return (
                  <CheckboxLabel
                    key={opt.id}
                    className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-1 py-1.5 hover:bg-muted/50"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggleSpreadType(opt.id)}
                      aria-label={opt.label}
                    />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm">{opt.label}</span>
                      <span className="truncate text-xs text-muted-foreground">{opt.hint}</span>
                    </span>
                  </CheckboxLabel>
                )
              })}
            </div>
          </section>

          {showSiTwap ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-medium text-foreground">График</h3>
              <CheckboxLabel className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-1 py-1.5 hover:bg-muted/50">
                <Checkbox
                  checked={siTwapEnabled}
                  onCheckedChange={() => toggleSiTwap()}
                  aria-label="TWAP SI на графике"
                />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm">TWAP SI на графике</span>
                  <span className="truncate text-xs text-muted-foreground">
                    Архив qscalp и сделки SI, точки и тултип
                  </span>
                </span>
              </CheckboxLabel>
            </section>
          ) : null}

          <Button type="button" variant="secondary" className="self-end" onClick={() => onOpenChange(false)}>
            Готово
          </Button>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
