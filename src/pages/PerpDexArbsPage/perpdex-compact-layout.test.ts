import { describe, expect, it } from 'vitest'
import { isPerpDexCompactLandscape, isPerpDexCompactLayout } from './perpdex-compact-layout'

describe('isPerpDexCompactLayout', () => {
  it('портрет iPhone 16 — компакт', () => {
    expect(isPerpDexCompactLayout(393, 852)).toBe(true)
  })

  it('портрет iPhone 16 Pro Max — компакт', () => {
    expect(isPerpDexCompactLayout(440, 956)).toBe(true)
  })

  it('ландшафт iPhone 16 Pro Max — компакт, хотя ширина больше 768', () => {
    expect(isPerpDexCompactLayout(956, 440)).toBe(true)
  })

  it('ландшафт iPhone 16 — компакт', () => {
    expect(isPerpDexCompactLayout(852, 393)).toBe(true)
  })

  it('планшет 768×1024 — десктопный ряд', () => {
    expect(isPerpDexCompactLayout(768, 1024)).toBe(false)
  })

  it('десктоп 1280×800 — десктопный ряд', () => {
    expect(isPerpDexCompactLayout(1280, 800)).toBe(false)
  })
})

describe('isPerpDexCompactLandscape', () => {
  it('ландшафт iPhone — да', () => {
    expect(isPerpDexCompactLandscape(956, 440)).toBe(true)
  })

  it('портрет iPhone — нет', () => {
    expect(isPerpDexCompactLandscape(393, 852)).toBe(false)
  })

  it('десктоп — нет', () => {
    expect(isPerpDexCompactLandscape(1280, 800)).toBe(false)
  })
})
