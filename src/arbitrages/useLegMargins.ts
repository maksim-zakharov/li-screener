import { useEffect, useMemo, useState } from 'react'
import { isExternalArbLegCode } from '@/arbitrages/arb-leg-catalog'
import {
  resolveBybitfxLegMarginsRub,
  resolveExternalLegVolumesRub,
} from '@/arbitrages/arb-external-leg-volume'
import { isBybitfxChartTicker } from '@/api/bybitfx.api'
import { fetchAlorMoexLegMetricsByCode } from '@/arbitrages/alor-moex-leg-metrics'

/**
 * ГО и объём контракта (₽) по кодам ног.
 * MOEX — Alor Security + Quotes; crypto/forex — lastUsd × курс ЦБ USD/RUB;
 * BybitFX — last × contractSize × курс, ГО = объём / плечо.
 */
export function useLegMargins(codes: string[]): {
  /** code → ГО ₽ */
  marginByCode: Record<string, number | null>
  /** code → объём 1 контракта ₽ */
  volumeByCode: Record<string, number | null>
  /** Идёт загрузка */
  loading: boolean
  /** Ошибка загрузки каталога */
  error: string | null
} {
  const key = useMemo(() => codes.join('|'), [codes])
  const [marginByCode, setMarginByCode] = useState<Record<string, number | null>>({})
  const [volumeByCode, setVolumeByCode] = useState<Record<string, number | null>>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (codes.length === 0) {
      setMarginByCode({})
      setVolumeByCode({})
      setLoading(false)
      setError(null)
      return
    }

    let cancelled = false
    setLoading(true)
    setError(null)

    void (async () => {
      try {
        const moexCodes = codes.filter((code) => !isExternalArbLegCode(code))
        const externalCodes = codes.filter((code) => isExternalArbLegCode(code))
        const [alorMetrics, externalVolumes] = await Promise.all([
          moexCodes.length > 0
            ? fetchAlorMoexLegMetricsByCode(moexCodes)
            : Promise.resolve({} as Record<string, { volumeRub: number | null; marginRub: number | null }>),
          externalCodes.length > 0
            ? resolveExternalLegVolumesRub(externalCodes)
            : Promise.resolve({} as Record<string, number | null>),
        ])
        const bybitfxMargins =
          externalCodes.some((code) => isBybitfxChartTicker(code))
            ? await resolveBybitfxLegMarginsRub(externalCodes, externalVolumes)
            : ({} as Record<string, number | null>)
        if (cancelled) {
          return
        }
        const nextMargin: Record<string, number | null> = {}
        const nextVolume: Record<string, number | null> = {}
        for (const code of codes) {
          if (isExternalArbLegCode(code)) {
            nextMargin[code] = isBybitfxChartTicker(code) ? (bybitfxMargins[code] ?? null) : null
            nextVolume[code] = externalVolumes[code] ?? null
            continue
          }
          const metrics = alorMetrics[code]
          nextMargin[code] = metrics?.marginRub ?? null
          nextVolume[code] = metrics?.volumeRub ?? null
        }
        setMarginByCode(nextMargin)
        setVolumeByCode(nextVolume)
        setLoading(false)
      } catch (err) {
        if (cancelled) {
          return
        }
        console.warn('ГО / объём ног:', err)
        setError(err instanceof Error ? err.message : String(err))
        setMarginByCode({})
        setVolumeByCode({})
        setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return { marginByCode, volumeByCode, loading, error }
}
