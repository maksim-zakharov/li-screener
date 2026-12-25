import { describe, expect, it } from 'vitest'
import {
  calcPropMoexGoRub,
  PROP_MARGIN_COEFFICIENT_DEFAULT,
  resolvePropMarginCoefficient,
} from '@/arbitrages/prop-margin-coefficient'

describe('prop-margin-coefficient', () => {
  it('USDRUBF / GLDRUBF / CNYRUBF: коэффициент 2', () => {
    expect(resolvePropMarginCoefficient('USDRUBF')).toBe(2)
    expect(resolvePropMarginCoefficient('GLDRUBF')).toBe(2)
    expect(resolvePropMarginCoefficient('CNYRUBF')).toBe(2)
    expect(resolvePropMarginCoefficient('MOEX:USDRUBF')).toBe(2)
  })

  it('SI / EU / CNY / ED / UCNY 3.27: коэффициент 1.5, регистр не важен', () => {
    expect(resolvePropMarginCoefficient('SI-3.27')).toBe(1.5)
    expect(resolvePropMarginCoefficient('Si-3.27')).toBe(1.5)
    expect(resolvePropMarginCoefficient('EU-3.27')).toBe(1.5)
    expect(resolvePropMarginCoefficient('Eu-6.27')).toBe(1.5)
    expect(resolvePropMarginCoefficient('CNY-3.27')).toBe(1.5)
    expect(resolvePropMarginCoefficient('ED-3.27')).toBe(1.5)
    expect(resolvePropMarginCoefficient('UCNY-9.27')).toBe(1.5)
  })

  it('GOLD / MIX и неизвестный тикер: коэффициент 1', () => {
    expect(resolvePropMarginCoefficient('GOLD-3.27')).toBe(1)
    expect(resolvePropMarginCoefficient('MIX-3.27')).toBe(1)
    expect(resolvePropMarginCoefficient('SI-3.28')).toBe(1)
    expect(resolvePropMarginCoefficient('CNYRUB_TOM')).toBe(PROP_MARGIN_COEFFICIENT_DEFAULT)
  })

  it('ГО пропа = биржевое × коэффициент', () => {
    expect(calcPropMoexGoRub(10_000, 'USDRUBF')).toBe(20_000)
    expect(calcPropMoexGoRub(10_000, 'SI-3.27')).toBe(15_000)
    expect(calcPropMoexGoRub(10_000, 'GOLD-3.27')).toBe(10_000)
    expect(calcPropMoexGoRub(null, 'USDRUBF')).toBeNull()
    expect(calcPropMoexGoRub(0, 'USDRUBF')).toBeNull()
  })
})
