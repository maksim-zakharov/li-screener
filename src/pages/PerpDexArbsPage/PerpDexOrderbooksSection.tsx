import { cn } from '@/lib/utils'
import { PerpDexOrderbookWidget } from './PerpDexOrderbookWidget'
import type { PerpDexArbLeg, PerpDexArbPair } from './perpdex-types'

interface PerpDexOrderbooksSectionProps {
  /** Выбранная пара */
  chartArb: PerpDexArbPair
  /** Ноги стаканов */
  orderbookLegs: PerpDexArbLeg[]
  /** Стаканы рядом (ландшафт телефона) */
  sideBySide?: boolean
  /** Разделители между ногами */
  dividers?: boolean
}

/**
 * Два стакана ног выбранной пары PerpDex.
 */
export function PerpDexOrderbooksSection({
  chartArb,
  orderbookLegs,
  sideBySide = false,
  dividers = true,
}: PerpDexOrderbooksSectionProps) {
  return (
    <div
      className={cn(
        'flex min-h-0 min-w-0 flex-1 overflow-hidden',
        sideBySide ? 'flex-row' : 'flex-col',
      )}
    >
      {orderbookLegs.map((leg) => (
        <div
          key={`${leg.exchange}:${leg.quoteSymbol ?? ''}`}
          className={cn(
            'min-h-0 min-w-0 flex-1 overflow-hidden',
            dividers && (sideBySide ? 'border-l border-border first:border-l-0' : 'border-t border-border first:border-t-0'),
          )}
        >
          <PerpDexOrderbookWidget exchange={leg.exchange} ticker={chartArb.ticker} quoteSymbol={leg.quoteSymbol} />
        </div>
      ))}
    </div>
  )
}
