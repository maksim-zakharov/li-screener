import {
  type ArbCategoryId,
  type ArbForexAvailability,
  type ArbSourceId,
} from '@/arbitrages/arb-pairs'
import { Button } from '@/components/ui/button'
import { Checkbox, CheckboxLabel } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/** Иконки источников. */
const SOURCE_ICON: Partial<Record<ArbSourceId, string>> = {
  moex: 'https://s3-symbol-logo.tradingview.com/moscow-exchange--big.svg',
  hl: 'https://s2.coinmarketcap.com/static/img/coins/64x64/32196.png',
  bn: 'https://s2.coinmarketcap.com/static/img/exchanges/64x64/270.png',
  aster: 'https://s2.coinmarketcap.com/static/img/coins/64x64/36341.png',
  bybit: 'https://s2.coinmarketcap.com/static/img/exchanges/64x64/521.png',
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
]

/** Категории спредов. */
const CATEGORY_OPTIONS: { id: ArbCategoryId; label: string }[] = [
  { id: 'forex', label: 'Forex' },
  { id: 'moexStocks', label: 'MOEX Акции' },
  { id: 'usStocks', label: 'US Акции' },
  { id: 'crypto', label: 'Crypto' },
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
  /** Смена источников */
  onSourcesChange: (sources: Set<ArbSourceId>) => void
  /** Смена категорий */
  onCategoriesChange: (categories: Set<ArbCategoryId>) => void
  /** Доступность брокеров */
  availability: ArbForexAvailability
}

/**
 * Модалка настроек списка арбитражей: источники + категории.
 */
export function ArbListSettingsDialog({
  open,
  onOpenChange,
  sources,
  categories,
  onSourcesChange,
  onCategoriesChange,
  availability,
}: ArbListSettingsDialogProps) {
  const visibleSources = SOURCE_OPTIONS.filter((opt) => {
    if (opt.id === 'fxpro') return availability.fxpro
    if (opt.id === 'alfafx') return availability.alfafx
    if (opt.id === 'bcsfx') return availability.bcsfx
    if (opt.id === 'vantage') return availability.vantage
    if (opt.id === 'gerchik') return availability.gerchik
    return true
  })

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" showCloseButton>
        <DialogHeader>
          <DialogTitle>Настройки списка</DialogTitle>
          <DialogDescription>
            Источники и категории спредов. По умолчанию — MOEX и Forex.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-5 px-4 pb-4 sm:px-6 sm:pb-6">
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-foreground">Источники</h3>
            <p className="text-xs text-muted-foreground">Биржи и брокеры</p>
            <div className="flex flex-col gap-1.5">
              {visibleSources.map((opt) => {
                const checked = sources.has(opt.id)
                const iconSrc = SOURCE_ICON[opt.id]
                return (
                  <CheckboxLabel
                    key={opt.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1.5 hover:bg-muted/50"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggleSource(opt.id)}
                      aria-label={opt.label}
                    />
                    {iconSrc ? (
                      <img src={iconSrc} alt="" className="size-4 shrink-0 rounded-full" />
                    ) : null}
                    <span className="text-sm">{opt.label}</span>
                  </CheckboxLabel>
                )
              })}
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-foreground">Категории</h3>
            <div className="flex flex-col gap-1.5">
              {CATEGORY_OPTIONS.map((opt) => {
                const checked = categories.has(opt.id)
                return (
                  <CheckboxLabel
                    key={opt.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1.5 hover:bg-muted/50"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggleCategory(opt.id)}
                      aria-label={opt.label}
                    />
                    <span className="text-sm">{opt.label}</span>
                  </CheckboxLabel>
                )
              })}
            </div>
          </section>

          <Button type="button" variant="secondary" className="self-end" onClick={() => onOpenChange(false)}>
            Готово
          </Button>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
