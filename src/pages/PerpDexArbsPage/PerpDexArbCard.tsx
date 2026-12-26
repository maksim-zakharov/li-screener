import { Copy, EyeOff, Star } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardHeader, CardTitle } from '@max89701/react-bybit-uikit/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '@max89701/react-bybit-uikit/tooltip'
import { cn } from '@/lib/utils'
import { formatFundingTime } from './perpdex-enrich'
import { formatPerpDexLegCaption } from './perpdex-normalize'
import type { EnrichedArbDisplay, PerpDexArbLeg, PerpDexArbPair } from './perpdex-types'

interface PerpDexArbCardProps {
  /** Обогащённая пара для отображения */
  arb: EnrichedArbDisplay
  /** Выбор пары */
  onSelect: (arb: PerpDexArbPair) => void
  /** Пара в избранном */
  isFavorite: (key: string) => boolean
  /** Ключ пары в избранном */
  getArbPairKey: (arb: PerpDexArbPair) => string
  /** Переключить избранное */
  toggleFavorite: (key: string) => void
  /** Скрыть тикер из списка */
  onHideTicker: (ticker: string) => void
  /** Увеличенные зоны нажатия на мобилке */
  compact?: boolean
}

function formatHeaderPrice(value: number): string {
  if (!Number.isFinite(value) || value === 0) {
    return '—'
  }
  if (value >= 1000) {
    return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
  }
  if (value >= 1) {
    return value.toFixed(4)
  }
  return value.toPrecision(4)
}

function formatVolume(value: number | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(0)}K`
  return value.toFixed(0)
}

function ArbCardMetric({
  label,
  value,
  positive,
  compact,
}: {
  label: string
  value: string
  positive: boolean
  compact: boolean
}) {
  return (
    <div className="flex min-w-0 flex-col justify-center gap-0.5">
      <span className="text-[12px] leading-[14px] text-muted-foreground">{label}</span>
      <span
        className={cn('tabular-nums', positive ? 'text-emerald-400' : 'text-destructive')}
        style={{ fontWeight: 600, fontSize: compact ? '15px' : '16px', lineHeight: compact ? '20px' : '24px' }}
      >
        {value}
      </span>
    </div>
  )
}

function ExchangePanel({
  side,
  ticker,
  leg,
  funding,
  fundingTimeMs,
  compact,
}: {
  side: 'sell' | 'buy'
  ticker: string
  leg: PerpDexArbLeg
  funding?: number
  fundingTimeMs?: number | null
  compact: boolean
}) {
  const sell = side === 'sell'
  const fundingText =
    funding != null && Number.isFinite(funding) ? `${funding >= 0 ? '+' : ''}${funding.toFixed(4)}%` : '—'
  const timeText = formatFundingTime(null, fundingTimeMs)
  const volumeText = formatVolume(leg.volume24hUsdt)
  const priceText = formatHeaderPrice(leg.last)
  const marketText = formatPerpDexLegCaption(leg.exchange, ticker, leg.quoteSymbol)

  if (compact) {
    return (
      <div className={cn('flex flex-col gap-1 px-3 py-2', sell ? 'bg-red-500/10' : 'bg-emerald-500/10')}>
        <div className="flex min-w-0 items-baseline justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] leading-[14px] text-muted-foreground">{sell ? 'Продать' : 'Купить'}</div>
            <div className="truncate text-xs font-medium">{marketText}</div>
          </div>
          <div className="shrink-0 text-right">
            <div className="text-[11px] leading-[14px] text-muted-foreground">Цена</div>
            <div className="tabular-nums text-xs">{priceText}</div>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div className="min-w-0">
            <div className="text-[11px] leading-[14px] text-muted-foreground">Фандинг</div>
            <div className="truncate tabular-nums text-xs">{fundingText}</div>
          </div>
          <div className="min-w-0">
            <div className="text-[11px] leading-[14px] text-muted-foreground">До выплаты</div>
            <div className="truncate tabular-nums text-xs">{timeText}</div>
          </div>
          <div className="min-w-0">
            <div className="text-[11px] leading-[14px] text-muted-foreground">Объём 24ч</div>
            <div className="truncate tabular-nums text-xs">{volumeText}</div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={cn('flex items-stretch gap-2 px-3 py-1.5', sell ? 'bg-red-500/10' : 'bg-emerald-500/10')}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="truncate text-[12px] leading-[14px] text-muted-foreground">{sell ? 'Продать' : 'Купить'}</div>
        <div className="truncate text-xs font-medium">{marketText}</div>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="text-[12px] leading-[14px] text-muted-foreground">Цена</div>
        <div className="tabular-nums text-xs">{priceText}</div>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="text-[12px] leading-[14px] text-muted-foreground">Фандинг</div>
        <div className="tabular-nums text-xs">{fundingText}</div>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="text-[12px] leading-[14px] text-muted-foreground">До выплаты</div>
        <div className="tabular-nums text-xs">{timeText}</div>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="text-[12px] leading-[14px] text-muted-foreground">Объём 24ч</div>
        <div className="tabular-nums text-xs">{volumeText}</div>
      </div>
    </div>
  )
}

/**
 * Карточка пары PerpDex в списке.
 */
export function PerpDexArbCard({
  arb,
  onSelect,
  isFavorite,
  getArbPairKey,
  toggleFavorite,
  onHideTicker,
  compact = false,
}: PerpDexArbCardProps) {
  const spreadPositive = arb.spread > 0
  const fundingPositive = arb.funding >= 0
  const spreadValue = `${spreadPositive ? '+' : ''}${arb.spread.toFixed(2)}%`
  const fundingValue = Number.isFinite(arb.funding) ? `${fundingPositive ? '+' : ''}${arb.funding.toFixed(4)}%` : '—'
  const pairKey = getArbPairKey(arb)
  const favorite = isFavorite(pairKey)
  const iconHitClass = compact
    ? 'inline-flex size-9 shrink-0 items-center justify-center'
    : 'inline-flex shrink-0 items-center justify-center'

  const selectPair = () => {
    onSelect({
      ticker: arb.ticker,
      left: arb.left,
      right: arb.right,
      ratio: arb.ratio,
    })
  }

  const copyTicker = (event: { stopPropagation: () => void }) => {
    event.stopPropagation()
    void navigator.clipboard
      .writeText(arb.ticker)
      .then(() => {
        toast.success(`Скопировано: ${arb.ticker}`)
      })
      .catch(() => {
        toast.error('Не удалось скопировать тикер')
      })
  }

  return (
    <Card
      className={cn(
        'w-full min-w-0 shrink-0 cursor-pointer overflow-x-hidden rounded-none border-0 p-0 shadow-none transition-colors',
        'hover:bg-[rgb(192_210_231/12%)]',
        arb.isSelected && 'bg-[rgb(192_210_231/12%)]',
      )}
      onClick={selectPair}
    >
      <CardHeader className={cn('grid-rows-none gap-1 px-3 pb-0', compact ? 'pt-2' : 'pt-3')}>
        <div className="mb-1 flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className={iconHitClass}
                  aria-label={favorite ? 'Убрать из избранного' : 'В избранное'}
                  onClick={(e) => {
                    e.stopPropagation()
                    toggleFavorite(pairKey)
                  }}
                >
                  <Star
                    className={cn(
                      'h-3.5 w-3.5 cursor-pointer transition-colors',
                      favorite ? 'fill-yellow-500 text-yellow-500' : 'text-foreground hover:text-yellow-500',
                    )}
                  />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                <p>{favorite ? 'Убрать из избранного' : 'В избранное'}</p>
              </TooltipContent>
            </Tooltip>
            <CardTitle className={cn('truncate font-bold tabular-nums', compact ? 'text-base' : 'text-lg')}>
              {arb.ticker}
            </CardTitle>
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" className={iconHitClass} aria-label="Копировать" onClick={copyTicker}>
                  <Copy className="h-3.5 w-3.5 cursor-pointer text-foreground transition-colors hover:text-primary" />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                <p>Копировать</p>
              </TooltipContent>
            </Tooltip>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <ArbCardMetric label="Спред" value={spreadValue} positive={spreadPositive} compact={compact} />
            <ArbCardMetric label="Фандинг" value={fundingValue} positive={fundingPositive} compact={compact} />
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className={iconHitClass}
                  aria-label="Скрыть монету"
                  onClick={(e) => {
                    e.stopPropagation()
                    onHideTicker(arb.ticker)
                  }}
                >
                  <EyeOff className="h-3.5 w-3.5 cursor-pointer text-foreground transition-colors hover:text-primary" />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                <p>Скрыть монету</p>
              </TooltipContent>
            </Tooltip>
          </div>
        </div>
        <div className="-mx-3 flex flex-col">
          <ExchangePanel
            side="sell"
            ticker={arb.ticker}
            leg={arb.sellExchange}
            funding={arb.sellFunding}
            fundingTimeMs={arb.sellFundingTimeMs}
            compact={compact}
          />
          <ExchangePanel
            side="buy"
            ticker={arb.ticker}
            leg={arb.buyExchange}
            funding={arb.buyFunding}
            fundingTimeMs={arb.buyFundingTimeMs}
            compact={compact}
          />
        </div>
      </CardHeader>
    </Card>
  )
}
