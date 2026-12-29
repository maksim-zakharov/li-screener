import { useCallback, useEffect, useState } from 'react'
import {
  CLUSTER_CHART_TWAP_MAX_INTERVAL_STORAGE_KEY,
  CLUSTER_CHART_TWAP_MIN_INTERVAL_STORAGE_KEY,
  CLUSTER_CHART_TWAP_MIN_VOLUME_PER_MIN_STORAGE_KEY,
  CLUSTER_CHART_TWAP_TARGET_VOLUME_STORAGE_KEY,
} from '@/ClusterChart/cluster-chart-twap-filter'
import {
  parseScalpTwapChartFilters,
  readScalpTwapChartFilterInputs,
  SCALP_TWAP_CHART_FILTERS_CHANGE_EVENT,
  writeScalpTwapChartFilterInputs,
  type ScalpTwapChartFilterInputs,
  type ScalpTwapChartFilters,
} from '@/pages/ScalpPage/scalp-twap-filters'

/** Ключи localStorage фильтров TWAP кластерного графика. */
const CHART_FILTER_STORAGE_KEYS = new Set<string>([
  CLUSTER_CHART_TWAP_MIN_VOLUME_PER_MIN_STORAGE_KEY,
  CLUSTER_CHART_TWAP_MIN_INTERVAL_STORAGE_KEY,
  CLUSTER_CHART_TWAP_MAX_INTERVAL_STORAGE_KEY,
  CLUSTER_CHART_TWAP_TARGET_VOLUME_STORAGE_KEY,
])

/**
 * Фильтры TWAP тикера: те же значения, что на кластерном графике.
 */
export function useScalpTwapChartFilters(symbol: string): {
  inputs: ScalpTwapChartFilterInputs
  filters: ScalpTwapChartFilters
  setInputs: (next: ScalpTwapChartFilterInputs) => void
} {
  const [inputs, setInputsState] = useState<ScalpTwapChartFilterInputs>(() =>
    readScalpTwapChartFilterInputs(symbol),
  )

  useEffect(() => {
    setInputsState(readScalpTwapChartFilterInputs(symbol))
  }, [symbol])

  useEffect(() => {
    const sync = () => setInputsState(readScalpTwapChartFilterInputs(symbol))
    const onStorage = (event: StorageEvent) => {
      if (event.key == null || CHART_FILTER_STORAGE_KEYS.has(event.key)) sync()
    }
    window.addEventListener(SCALP_TWAP_CHART_FILTERS_CHANGE_EVENT, sync)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(SCALP_TWAP_CHART_FILTERS_CHANGE_EVENT, sync)
      window.removeEventListener('storage', onStorage)
    }
  }, [symbol])

  const setInputs = useCallback(
    (next: ScalpTwapChartFilterInputs) => {
      setInputsState(writeScalpTwapChartFilterInputs(symbol, next))
    },
    [symbol],
  )

  return {
    inputs,
    filters: parseScalpTwapChartFilters(inputs),
    setInputs,
  }
}
