import { afterEach, describe, expect, it, vi } from 'vitest'
import { isAlorMdPublicUrl } from './alor-md-shared-protocol'
import { resolveAlorMdCacheTtlMs } from './alor-md-read-cache'
import { fetchAlorDirect, resetAlorMdDirectCache } from './alor-md-shared-bridge'

afterEach(() => {
  resetAlorMdDirectCache()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('isAlorMdPublicUrl', () => {
  it('принимает только api.alor.ru', () => {
    expect(isAlorMdPublicUrl('https://api.alor.ru/md/v2/Securities?limit=1000')).toBe(true)
    expect(isAlorMdPublicUrl('https://crypto-spreads.com/alor/securities/MOEX/SBER')).toBe(false)
  })
})

describe('resolveAlorMdCacheTtlMs', () => {
  it('каталог Securities с limit>=500 кеширует на час', () => {
    expect(
      resolveAlorMdCacheTtlMs(
        'https://api.alor.ru/md/v2/Securities?exchange=MOEX&sector=FORTS&limit=1000&offset=0',
      ),
    ).toBe(3_600_000)
  })

  it('alltrades не кеширует', () => {
    expect(
      resolveAlorMdCacheTtlMs(
        'https://api.alor.ru/md/v2/Securities/MOEX/SI-3.27/alltrades?take=1000',
      ),
    ).toBe(0)
  })
})

describe('fetchAlorDirect', () => {
  it('ходит в api.alor.ru и отдаёт сырое тело', async () => {
    const fetchMock = vi.fn(async () => {
      return new Response('[{"symbol":"SI-3.27"}]', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const res = await fetchAlorDirect(
      'https://api.alor.ru/md/v2/Securities?exchange=MOEX&sector=FORTS&limit=1000&offset=0',
    )
    expect(res.ok).toBe(true)
    expect(await res.json()).toEqual([{ symbol: 'SI-3.27' }])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('https://api.alor.ru/md/v2/Securities')
  })

  it('повторный каталог берёт из кеша без второго fetch', async () => {
    const fetchMock = vi.fn(async () => {
      return new Response('[{"symbol":"CNY-3.27"}]', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    const url =
      'https://api.alor.ru/md/v2/Securities?exchange=MOEX&sector=FORTS&limit=1000&offset=0'

    await fetchAlorDirect(url)
    const second = await fetchAlorDirect(url)
    expect(await second.json()).toEqual([{ symbol: 'CNY-3.27' }])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
