import { describe, expect, it } from 'vitest'
import { SCALP_TWAP_DEFAULT_H, SCALP_TWAP_DEFAULT_W } from '@/pages/ScalpPage/scalp-chart-layout'
import {
  hasTauriWindowIpc,
  resolveScalpTwapOverlayLabel,
  resolveScalpTwapOverlayOpenSize,
  resolveScalpTwapOverlayUrl,
  SCALP_TWAP_OVERLAY_H,
  SCALP_TWAP_OVERLAY_W,
} from './scalp-twap-overlay-window'

describe('resolveScalpTwapOverlayLabel', () => {
  it('заменяет точку в тикере для label окна', () => {
    expect(resolveScalpTwapOverlayLabel('SI-3.27')).toBe('scalp-twap-SI-3_27')
  })

  it('оставляет дефис и подчёркивание', () => {
    expect(resolveScalpTwapOverlayLabel('CNYRUB_TOM')).toBe('scalp-twap-CNYRUB_TOM')
  })
})

describe('resolveScalpTwapOverlayUrl', () => {
  it('собирает HashRouter URL overlay с тикером', () => {
    expect(resolveScalpTwapOverlayUrl('SI-3.27', '/')).toBe('/index.html#/scalp-twap?symbol=SI-3.27')
  })

  it('кодирует спецсимволы тикера', () => {
    expect(resolveScalpTwapOverlayUrl('A B', '/')).toBe('/index.html#/scalp-twap?symbol=A%20B')
  })
})

describe('размер overlay TWAP', () => {
  it('совпадает с виджетом на странице скальпа', () => {
    expect(SCALP_TWAP_OVERLAY_W).toBe(SCALP_TWAP_DEFAULT_W)
    expect(SCALP_TWAP_OVERLAY_H).toBe(SCALP_TWAP_DEFAULT_H)
    expect(SCALP_TWAP_OVERLAY_W).toBe(320)
    expect(SCALP_TWAP_OVERLAY_H).toBe(360)
  })

  it('берёт размер текущего виджета', () => {
    expect(resolveScalpTwapOverlayOpenSize({ width: 480, height: 420 })).toEqual({
      width: 480,
      height: 420,
    })
  })

  it('не даёт overlay уже 160', () => {
    expect(resolveScalpTwapOverlayOpenSize({ width: 120, height: 200 })).toEqual({
      width: 160,
      height: 200,
    })
  })
})

describe('hasTauriWindowIpc', () => {
  it('в обычном браузере IPC нет', () => {
    expect(hasTauriWindowIpc()).toBe(false)
  })
})
