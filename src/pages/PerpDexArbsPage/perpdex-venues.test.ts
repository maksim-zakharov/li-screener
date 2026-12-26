import { describe, expect, it } from 'vitest'
import { isPerpDexVenueRuntimeAvailable, listPerpDexVenues } from './perpdex-venues'

describe('listPerpDexVenues', () => {
  it('без Tauri не отдаёт EdgeX', () => {
    expect(listPerpDexVenues(false).map((venue) => venue.id)).toEqual(['hyperliquid', 'aster'])
  })

  it('в Tauri оставляет EdgeX', () => {
    expect(listPerpDexVenues(true).map((venue) => venue.id)).toEqual(['hyperliquid', 'aster', 'edgex'])
  })
})

describe('isPerpDexVenueRuntimeAvailable', () => {
  it('EdgeX доступен только в Tauri', () => {
    expect(isPerpDexVenueRuntimeAvailable('EDGEX', false)).toBe(false)
    expect(isPerpDexVenueRuntimeAvailable('EDGEX', true)).toBe(true)
    expect(isPerpDexVenueRuntimeAvailable('Aster', false)).toBe(true)
  })
})
