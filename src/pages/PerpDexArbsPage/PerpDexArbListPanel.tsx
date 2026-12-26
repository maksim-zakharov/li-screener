import { Search } from 'lucide-react'
import { Button } from '@max89701/react-bybit-uikit/button'
import { Input } from '@max89701/react-bybit-uikit/input'
import { Spinner } from '@max89701/react-bybit-uikit/spinner'
import { cn } from '@/lib/utils'
import { PerpDexArbCard } from './PerpDexArbCard'
import { perpDexArbStorageKey } from './perpdex-slug'
import type { PerpDexArbsSettings } from './perpdex-storage'
import { SortType, type EnrichedArbDisplay, type PerpDexArbPair } from './perpdex-types'
import { listPerpDexVenues } from './perpdex-venues'

interface PerpDexArbListPanelProps {
  /** Настройки фильтров списка */
  settings: PerpDexArbsSettings
  /** Патч настроек */
  onSettingsChange: (next: PerpDexArbsSettings) => void
  /** Показать только избранное */
  showFavorites: boolean
  /** Переключить избранное (десктоп) */
  onToggleFavorites: () => void
  /** Скрыть кнопку «Избранное» — на мобилке это отдельный таб */
  hideFavoritesToggle?: boolean
  /** Скрытые тикеры */
  excludedTickers: string[]
  /** Сбросить скрытые */
  onClearExcluded: () => void
  /** Первая загрузка */
  loading: boolean
  /** Видимые пары */
  visibleArbs: EnrichedArbDisplay[]
  /** Выбор пары */
  onSelect: (arb: PerpDexArbPair) => void
  /** Пара в избранном */
  isFavorite: (key: string) => boolean
  /** Переключить избранное пары */
  toggleFavorite: (key: string) => void
  /** Скрыть тикер */
  onHideTicker: (ticker: string) => void
  /** Компактные контролы под палец */
  compact?: boolean
  /** Плотный ряд фильтров в ландшафте телефона */
  dense?: boolean
}

/**
 * Фильтры и список пар PerpDex.
 */
export function PerpDexArbListPanel({
  settings,
  onSettingsChange,
  showFavorites,
  onToggleFavorites,
  hideFavoritesToggle = false,
  excludedTickers,
  onClearExcluded,
  loading,
  visibleArbs,
  onSelect,
  isFavorite,
  toggleFavorite,
  onHideTicker,
  compact = false,
  dense = false,
}: PerpDexArbListPanelProps) {
  const controlHeight = compact && !dense ? 'h-10' : 'h-8'
  const chipClass =
    compact && !dense ? 'rounded border px-2.5 py-1.5 text-xs' : 'rounded border px-1.5 py-0.5 text-[11px]'
  const filterPad = compact && !dense ? 'p-3' : 'p-2'
  const emptyText = showFavorites ? 'Нет избранных пар' : 'Нет пар по текущим фильтрам'

  const toggleVenue = (exchange: string, currentlyOn: boolean) => {
    const next = currentlyOn
      ? settings.enabledExchanges.filter((item) => item.toUpperCase() !== exchange.toUpperCase())
      : [...settings.enabledExchanges, exchange]
    onSettingsChange({ ...settings, enabledExchanges: next })
  }

  const onVolumeMinChange = (raw: string) => {
    if (raw === '') {
      onSettingsChange({ ...settings, volumeMin: Number.NEGATIVE_INFINITY })
      return
    }
    const next = Number(raw)
    if (Number.isFinite(next)) {
      onSettingsChange({ ...settings, volumeMin: next })
    }
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className={cn('flex shrink-0 flex-col', compact && !dense ? 'gap-2' : 'gap-1.5', filterPad)}>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={settings.listSearch}
            onChange={(event) => onSettingsChange({ ...settings, listSearch: event.target.value })}
            placeholder="Тикер или биржа"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className={cn(controlHeight, 'pl-7')}
          />
        </div>
        <div className="flex flex-wrap gap-1">
          <Button
            size="md"
            variant={settings.sortType === SortType.Spread ? 'default' : 'outline'}
            className={compact && !dense ? 'h-9' : undefined}
            onClick={() => onSettingsChange({ ...settings, sortType: SortType.Spread })}
          >
            Спред
          </Button>
          <Button
            size="md"
            variant={settings.sortType === SortType.Funding ? 'default' : 'outline'}
            className={compact && !dense ? 'h-9' : undefined}
            onClick={() => onSettingsChange({ ...settings, sortType: SortType.Funding })}
          >
            Фандинг
          </Button>
          {hideFavoritesToggle ? null : (
            <Button
              size="md"
              variant={showFavorites ? 'default' : 'outline'}
              className={compact && !dense ? 'h-9' : undefined}
              onClick={onToggleFavorites}
            >
              Избранное
            </Button>
          )}
          {excludedTickers.length > 0 ? (
            <Button size="md" variant="outline" className={compact && !dense ? 'h-9' : undefined} onClick={onClearExcluded}>
              Показать скрытые
            </Button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Мин. спред, %
            <Input
              type="number"
              inputMode="decimal"
              className={cn(compact && !dense ? 'h-10 w-20' : 'h-7 w-20')}
              value={settings.minSpread}
              onChange={(event) => onSettingsChange({ ...settings, minSpread: Number(event.target.value) || 0 })}
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Объём 24ч, USDT
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              step={1000}
              className={cn(compact && !dense ? 'h-10 w-24' : 'h-7 w-24')}
              placeholder="от"
              value={Number.isFinite(settings.volumeMin) ? settings.volumeMin : ''}
              onChange={(event) => onVolumeMinChange(event.target.value)}
            />
          </label>
        </div>
        <div className="flex flex-wrap gap-1">
          {listPerpDexVenues().map((venue) => {
            const on = settings.enabledExchanges.some((item) => item.toUpperCase() === venue.exchange.toUpperCase())
            return (
              <button
                key={venue.id}
                type="button"
                className={cn(chipClass, on ? 'border-primary bg-primary/10' : 'border-border text-muted-foreground')}
                onClick={() => toggleVenue(venue.exchange, on)}
              >
                {venue.label}
              </button>
            )
          })}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch]">
        {loading ? (
          <div className="flex justify-center py-8">
            <Spinner className="size-6" />
          </div>
        ) : visibleArbs.length === 0 ? (
          <div className="px-3 py-6 text-sm text-muted-foreground">{emptyText}</div>
        ) : (
          visibleArbs.map((arb) => (
            <PerpDexArbCard
              key={perpDexArbStorageKey(arb)}
              arb={arb}
              compact={compact && !dense}
              onSelect={onSelect}
              isFavorite={isFavorite}
              getArbPairKey={perpDexArbStorageKey}
              toggleFavorite={toggleFavorite}
              onHideTicker={onHideTicker}
            />
          ))
        )}
      </div>
    </div>
  )
}
