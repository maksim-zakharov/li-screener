import { useState } from 'react'
import { OiChart } from '@/components/OiChart'
import { Tabs } from '@max89701/react-bybit-uikit/tabs'
import { UnderlineTabsList, UnderlineTabsTrigger } from '@max89701/react-bybit-uikit/underline-tabs'

const OI_TABS = [
  'SI-12.26',
  'SI-3.27',
  'CNY-12.26',
  'CNY-3.27',
  'EU-12.26',
  'EU-3.27',
  'CNYRUBF',
  'USDRUBF',
  'EURRUBF',
] as const
type OiTabTicker = (typeof OI_TABS)[number]

/**
 * Страница ОИ: TradingView (Alor) + Overlay Column (Δ ОИ + нарастание физ с 10:00 МСК).
 */
export function OpenInterestPage() {
  const [ticker, setTicker] = useState<OiTabTicker>('SI-12.26')

  return (
    <div className="flex h-[calc(100vh-var(--app-chrome-offset,3.5rem))] min-h-0 flex-col gap-2 pt-3 pb-0">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-3">
        <Tabs value={ticker} onValueChange={(value) => setTicker(value as OiTabTicker)}>
          <UnderlineTabsList>
            {OI_TABS.map((tab) => (
              <UnderlineTabsTrigger key={tab} value={tab}>
                {tab}
              </UnderlineTabsTrigger>
            ))}
          </UnderlineTabsList>
        </Tabs>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden px-0">
        <OiChart symbol={ticker} height="100%" />
      </div>
    </div>
  )
}
