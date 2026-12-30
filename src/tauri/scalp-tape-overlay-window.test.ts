import { describe, expect, it } from 'vitest'
import { SCALP_TWAP_DEFAULT_H, SCALP_TWAP_DEFAULT_W } from '@/pages/ScalpPage/scalp-chart-layout'
import {
  resolveScalpTapeOverlayLabel,
  resolveScalpTapeOverlayOpenSize,
  resolveScalpTapeOverlayUrl,
  SCALP_TAPE_OVERLAY_H,
  SCALP_TAPE_OVERLAY_W,
} from './scalp-tape-overlay-window'

describe('resolveScalpTapeOverlayLabel', () => {
  it('заменяет точку в тикере для label окна', () => {
    expect(resolveScalpTapeOverlayLabel('SI-3.27')).toBe('scalp-tape-SI-3_27')
  })

  it('оставляет дефис и подчёркивание', () => {
    expect(resolveScalpTapeOverlayLabel('CNYRUB_TOM')).toBe('scalp-tape-CNYRUB_TOM')
  })
})

describe('resolveScalpTapeOverlayUrl', () => {
  it('собирает HashRouter URL overlay с тикером', () => {
    expect(resolveScalpTapeOverlayUrl('SI-3.27', '/')).toBe('/index.html#/scalp-tape?symbol=SI-3.27')
  })

  it('кодирует спецсимволы тикера', () => {
    expect(resolveScalpTapeOverlayUrl('A B', '/')).toBe('/index.html#/scalp-tape?symbol=A%20B')
  })
})

describe('размер overlay ленты', () => {
  it('совпадает с виджетом на странице скальпа', () => {
    expect(SCALP_TAPE_OVERLAY_W).toBe(SCALP_TWAP_DEFAULT_W)
    expect(SCALP_TAPE_OVERLAY_H).toBe(SCALP_TWAP_DEFAULT_H)
    expect(SCALP_TAPE_OVERLAY_W).toBe(320)
    expect(SCALP_TAPE_OVERLAY_H).toBe(360)
  })

  it('берёт размер текущего виджета', () => {
    expect(resolveScalpTapeOverlayOpenSize({ width: 480, height: 420 })).toEqual({
      width: 480,
      height: 420,
    })
  })

  it('не даёт overlay уже 160', () => {
    expect(resolveScalpTapeOverlayOpenSize({ width: 120, height: 200 })).toEqual({
      width: 160,
      height: 200,
    })
  })
})
