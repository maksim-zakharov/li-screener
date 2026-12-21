import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  calcExternalLegMarginRub,
  fetchExternalLegLastUsdByCode,
  resolveBybitfxLegMarginsRub,
  resolveExternalLegVolumesRub,
} from '@/arbitrages/arb-external-leg-volume'

vi.mock('@/api/bybitfx.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/bybitfx.api')>()
  return {
    ...actual,
    fetchBybitfxQuotesMap: vi.fn(),
    fetchBybitfxSymbolMetaMap: vi.fn(),
  }
})

vi.mock('@/api/cbr-usd-rate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/cbr-usd-rate')>()
  return {
    ...actual,
    fetchCbrUsdRubRate: vi.fn(),
  }
})

vi.mock('@/api/bybit-futures', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/bybit-futures')>()
  return {
    ...actual,
    fetchBybitFuturesQuotes: vi.fn(),
  }
})

import { fetchBybitfxQuotesMap, fetchBybitfxSymbolMetaMap } from '@/api/bybitfx.api'
import { fetchBybitFuturesQuotes } from '@/api/bybit-futures'
import { fetchCbrUsdRubRate } from '@/api/cbr-usd-rate'

describe('calcExternalLegMarginRub', () => {
  it('объём₽ / плечо', () => {
    // XAU ~3678.7 × 83.36 ≈ 306663; /100 ≈ 3066.63
    const volumeRub = 3678.7 * 83.36
    expect(calcExternalLegMarginRub(volumeRub, 100)).toBeCloseTo(volumeRub / 100, 5)
  })

  it('учитывает contractMultiplier (Gate quanto)', () => {
    expect(calcExternalLegMarginRub(1000, 10, 0.01)).toBeCloseTo(1, 8)
  })

  it('без плеча / объёма → null', () => {
    expect(calcExternalLegMarginRub(null, 100)).toBeNull()
    expect(calcExternalLegMarginRub(1000, null)).toBeNull()
    expect(calcExternalLegMarginRub(0, 100)).toBeNull()
  })
})

describe('fetchExternalLegLastUsdByCode', () => {
  beforeEach(() => {
    vi.mocked(fetchBybitfxQuotesMap).mockReset()
    vi.mocked(fetchBybitFuturesQuotes).mockReset()
  })

  it('берёт last BybitFX XAUUSD+ и не путает с crypto BYBIT', async () => {
    vi.mocked(fetchBybitfxQuotesMap).mockResolvedValue(
      new Map([
        [
          'BYBITFX:XAUUSD+',
          {
            symbol: 'BYBITFX:XAUUSD+',
            bid: 2649,
            ask: 2651,
            last: 2650,
            tsMs: 1,
          },
        ],
      ]),
    )
    vi.mocked(fetchBybitFuturesQuotes).mockResolvedValue(new Map())

    const lasts = await fetchExternalLegLastUsdByCode(['BYBITFX:XAUUSD+', 'GOLD-3.27'])
    expect(fetchBybitfxQuotesMap).toHaveBeenCalledWith(['BYBITFX:XAUUSD+'])
    expect(fetchBybitFuturesQuotes).not.toHaveBeenCalled()
    expect(lasts.get('BYBITFX:XAUUSD+')).toBe(2650)
  })

  it('если last пустой — mid bid/ask', async () => {
    vi.mocked(fetchBybitfxQuotesMap).mockResolvedValue(
      new Map([
        [
          'BYBITFX:XAUUSD+',
          {
            symbol: 'BYBITFX:XAUUSD+',
            bid: 2648,
            ask: 2652,
            last: null,
            tsMs: 1,
          },
        ],
      ]),
    )

    const lasts = await fetchExternalLegLastUsdByCode(['BYBITFX:XAUUSD+'])
    expect(lasts.get('BYBITFX:XAUUSD+')).toBe(2650)
  })
})

describe('resolveExternalLegVolumesRub + BybitFX', () => {
  beforeEach(() => {
    vi.mocked(fetchBybitfxQuotesMap).mockReset()
    vi.mocked(fetchBybitfxSymbolMetaMap).mockReset()
    vi.mocked(fetchCbrUsdRubRate).mockReset()
  })

  it('объём 1 лота XAUUSD+ = last × 100 × курс ЦБ', async () => {
    vi.mocked(fetchBybitfxQuotesMap).mockResolvedValue(
      new Map([
        [
          'BYBITFX:XAUUSD+',
          {
            symbol: 'BYBITFX:XAUUSD+',
            bid: 2649,
            ask: 2651,
            last: 2650,
            tsMs: 1,
          },
        ],
      ]),
    )
    vi.mocked(fetchBybitfxSymbolMetaMap).mockResolvedValue(
      new Map([
        [
          'XAUUSD+',
          {
            symbol: 'XAUUSD+',
            contractSize: 100,
            leverage: 2000,
            currency: 'USD',
            priceCurrency: 'USD',
          },
        ],
      ]),
    )
    vi.mocked(fetchCbrUsdRubRate).mockResolvedValue(90)

    const volumes = await resolveExternalLegVolumesRub(['BYBITFX:XAUUSD+'])
    expect(volumes['BYBITFX:XAUUSD+']).toBeCloseTo(2650 * 100 * 90, 6)

    const margins = await resolveBybitfxLegMarginsRub(['BYBITFX:XAUUSD+'], volumes)
    expect(margins['BYBITFX:XAUUSD+']).toBeCloseTo((2650 * 100 * 90) / 2000, 6)
  })
})
