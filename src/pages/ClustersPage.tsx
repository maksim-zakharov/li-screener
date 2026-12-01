import { useState } from 'react'
import { ClusterChartPanel } from '@/ClusterChart/ClusterChartPanel'
import { Tabs } from '@/components/ui/tabs'
import { UnderlineTabsList, UnderlineTabsTrigger } from '@/components/ui/underline-tabs'
import { cn } from '@/lib/utils'

const CLUSTER_TAB_SYMBOLS = [
  'CNYRUB_TOM',
  'CNY000000TOD',
  'CNY-12.26',
  'EU-12.26',
  'SI-12.26',
] as const

type ClusterTabSymbol = (typeof CLUSTER_TAB_SYMBOLS)[number]

/**
 * Страница кластерных графиков (live Alor, сегодня).
 */
export function ClustersPage() {
  const [symbol, setSymbol] = useState<ClusterTabSymbol>('CNYRUB_TOM')

  return (
    <div className="flex h-[calc(100vh-var(--app-chrome-offset,3.5rem))] min-h-0 flex-col gap-2 px-3 pt-3 pb-0">
      <Tabs
        value={symbol}
        onValueChange={(v) => setSymbol(v as ClusterTabSymbol)}
        className="shrink-0"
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
