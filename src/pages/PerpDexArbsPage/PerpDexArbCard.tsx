import { Copy, EyeOff, Star } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardHeader, CardTitle } from '@max89701/react-bybit-uikit/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '@max89701/react-bybit-uikit/tooltip'
import { cn } from '@/lib/utils'
import { formatFundingTime } from './perpdex-enrich'
import type { EnrichedArbDisplay, PerpDexArbLeg, PerpDexArbPair } from './perpdex-types'

interface PerpDexArbCardProps {
  arb: EnrichedArbDisplay
  onSelect: (arb: PerpDexArbPair) => void
  isFavorite: (key: string) => boolean
  getArbPairKey: (arb: PerpDexArbPair) => string
  toggleFavorite: (key: string) => void
  onHideTicker: (ticker: string) => void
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

function ArbCardMetric({ label, value, positive }: { label: string; value: string; positive: boolean }) {
  return (
    <div className="flex min-w-0 flex-col justify-center gap-0.5">
      <span className="text-[12px] leading-[14px] text-muted-foreground">{label}</span>
      <span
        className={cn('tabular-nums', positive ? 'text-emerald-400' : 'text-destructive')}
        style={{ fontWeight: 600, fontSize: '16px', lineHeight: '24px' }}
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
}: {
  side: 'sell' | 'buy'
  ticker: string
  leg: PerpDexArbLeg
  funding?: number
  fundingTimeMs?: number | null
}) {
  const sell = side === 'sell'
  return (
    <div className={cn('flex items-stretch gap-2 px-3 py-1.5', sell ? 'bg-red-500/10' : 'bg-emerald-500/10')}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="truncate text-[12px] leading-[14px] text-muted-foreground">{sell ? 'Продать' : 'Купить'}</div>
        <div className="truncate text-xs font-medium">
          {leg.exchange} · {leg.quoteSymbol ?? ticker}
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="text-[12px] leading-[14px] text-muted-foreground">Цена</div>
        <div className="tabular-nums text-xs">{formatHeaderPrice(leg.last)}</div>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="text-[12px] leading-[14px] text-muted-foreground">Фандинг</div>
        <div className="tabular-nums text-xs">
          {funding != null && Number.isFinite(funding) ? `${funding >= 0 ? '+' : ''}${funding.toFixed(4)}%` : '—'}
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="text-[12px] leading-[14px] text-muted-foreground">До выплаты</div>
        <div className="tabular-nums text-xs">{formatFundingTime(null, fundingTimeMs)}</div>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="text-[12px] leading-[14px] text-muted-foreground">Объём 24ч</div>
        <div className="tabular-nums text-xs">{formatVolume(leg.volume24hUsdt)}</div>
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
}: PerpDexArbCardProps) {
  const spreadPositive = arb.spread > 0
  const fundingPositive = arb.funding >= 0
  const spreadValue = `${spreadPositive ? '+' : ''}${arb.spread.toFixed(2)}%`
  const fundingValue = Number.isFinite(arb.funding) ? `${fundingPositive ? '+' : ''}${arb.funding.toFixed(4)}%` : '—'
  const pairKey = getArbPairKey(arb)

  return (
    <Card
      className={cn(
        'w-full min-w-0 shrink-0 cursor-pointer overflow-x-hidden rounded-none border-0 p-0 shadow-none transition-colors',
        'hover:bg-[rgb(192_210_231/12%)]',
        arb.isSelected && 'bg-[rgb(192_210_231/12%)]',
      )}
      onClick={() =>
        onSelect({
          ticker: arb.ticker,
          left: arb.left,
          right: arb.right,
          ratio: arb.ratio,
        })
      }
    >
      <CardHeader className="grid-rows-none gap-1 px-3 pt-3 pb-0">
        <div className="mb-1 flex min-w-0 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Star
                  className={cn(
                    'h-3.5 w-3.5 shrink-0 cursor-pointer transition-colors',
                    isFavorite(pairKey) ? 'fill-yellow-500 text-yellow-500' : 'text-foreground hover:text-yellow-500',
                  )}
                  onClick={(e) => {
                    e.stopPropagation()
                    toggleFavorite(pairKey)
                  }}
                />
              </TooltipTrigger>
              <TooltipContent>
                <p>{isFavorite(pairKey) ? 'Убрать из избранного' : 'В избранное'}</p>
              </TooltipContent>
            </Tooltip>
            <CardTitle className="truncate text-lg font-bold tabular-nums">{arb.ticker}</CardTitle>
            <Tooltip>
              <TooltipTrigger asChild>
                <Copy
                  className="h-3.5 w-3.5 shrink-0 cursor-pointer text-foreground transition-colors hover:text-primary"
                  onClick={(e) => {
                    e.stopPropagation()
                    void navigator.clipboard
                      .writeText(arb.ticker)
                      .then(() => {
                        toast.success(`Скопировано: ${arb.ticker}`)
                      })
                      .catch(() => {
                        toast.error('Не удалось скопировать тикер')
                      })
                  }}
                />
              </TooltipTrigger>
              <TooltipContent>
                <p>Копировать</p>
              </TooltipContent>
            </Tooltip>
          </div>
          <div className="flex shrink-0 items-center gap-4">
            <ArbCardMetric label="Спред" value={spreadValue} positive={spreadPositive} />
            <ArbCardMetric label="Фандинг" value={fundingValue} positive={fundingPositive} />
            <Tooltip>
              <TooltipTrigger asChild>
                <EyeOff
                  className="h-3.5 w-3.5 shrink-0 cursor-pointer text-foreground transition-colors hover:text-primary"
                  onClick={(e) => {
                    e.stopPropagation()
                    onHideTicker(arb.ticker)
                  }}
                />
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
          />
          <ExchangePanel
            side="buy"
            ticker={arb.ticker}
            leg={arb.buyExchange}
            funding={arb.buyFunding}
            fundingTimeMs={arb.buyFundingTimeMs}
          />
        </div>
      </CardHeader>
    </Card>
  )
}
