import { useState } from 'react'
import { ClusterChartPanel } from '@/ClusterChart/ClusterChartPanel'
import { Tabs } from '@/components/ui/tabs'
import { UnderlineTabsList, UnderlineTabsTrigger } from '@/components/ui/underline-tabs'
import { cn } from '@/lib/utils'

/**
 * Те же инструменты, что вкладки `/scalping-si` на crypto-spreads
 * (`SCALPING_SI_TABS`): front SI/CNY + фиксированные контракты и спот/RUBF.
 */
const CLUSTER_TAB_SYMBOLS = [
  'SI-12.26',
  'SI-3.27',
  'CNY-12.26',
  'CNY-3.27',
  'EU-12.26',
  'EU-3.27',
  'CNYRUB_TOM',
  'CNY000000TOD',
  'USDRUBF',
  'CNYRUBF',
] as const

type ClusterTabSymbol = (typeof CLUSTER_TAB_SYMBOLS)[number]

/**
 * Страница кластерных графиков (live Alor, сегодня).
 */
export function ClustersPage() {
  const [symbol, setSymbol] = useState<ClusterTabSymbol>('SI-12.26')

  return (
    <div className="flex h-[calc(100vh-var(--app-chrome-offset,3.5rem))] min-h-0 flex-col gap-2 pt-3 pb-0">
      <Tabs
        value={symbol}
        onValueChange={(v) => setSymbol(v as ClusterTabSymbol)}
        className="shrink-0 px-3"
      >
        <UnderlineTabsList>
          {CLUSTER_TAB_SYMBOLS.map((tab) => (
            <UnderlineTabsTrigger key={tab} value={tab}>
              {tab}
            </UnderlineTabsTrigger>
          ))}
        </UnderlineTabsList>
      </Tabs>
      <ClusterChartPanel key={symbol} symbol={symbol} className={cn('min-h-0 flex-1')} />
    </div>
  )
}
