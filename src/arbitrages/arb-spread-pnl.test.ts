import { describe, expect, it } from 'vitest'
import { calcPositionLivePnl } from '@/arbitrages/arb-positions'
import {
  calcSpreadPointValueRub,
  resolveArbSpreadPnlDivisor,
} from '@/arbitrages/moex-iss-margin'

describe('arb spread PnL scale', () => {
  it('SI/USDRUBF: пункт спреда около оси 100 совпадает с объём×лоты/100', () => {
    const usdrubfVolume = 82.36 * 1000
    const spread = (83.281 / 82.36) * 100
    const byAxis = calcSpreadPointValueRub(usdrubfVolume, 1, 100, 1)
    const bySpread = calcSpreadPointValueRub(usdrubfVolume, 1, spread, 1)
    expect(byAxis).toBeCloseTo(823.6, 5)
    expect(bySpread).toBeCloseTo(usdrubfVolume / spread, 8)
    expect(Math.abs((bySpread ?? 0) - (byAxis ?? 0)) / (byAxis ?? 1)).toBeLessThan(0.02)
  })

  it('SI/CNY: стоимость пункта = объём CNY × лоты / текущий спред, а не /100', () => {
    const si = 83281
    const cny = 12.478
    const lotsCny = si / 1000 / cny
    const cnyVolume = (cny / 0.001) * 1
    const spread = (si / 1000 / cny) * 100
    const pointValue = calcSpreadPointValueRub(cnyVolume, lotsCny, spread, 1)
    const oldAxis = calcSpreadPointValueRub(cnyVolume, lotsCny, 100, 1)
    const truePoint = si / spread

    expect(spread).toBeGreaterThan(650)
    expect(spread).toBeLessThan(690)
    expect(pointValue).toBeCloseTo(truePoint, 6)
    expect(oldAxis! / pointValue!).toBeCloseTo(spread / 100, 6)
    expect(resolveArbSpreadPnlDivisor('SI-3.27/CNY-3.27', spread)).toBe(1)
  })

  it('SI/CNY: live PnL и TP совпадают с рублёвым ходом SI при неизменном CNY', () => {
    const avgSi = 83000
    const lastSi = 83281
    const cny = 12.478
    const lotsCny = lastSi / 1000 / cny
    const cnyVolume = cny * 1000
    const avgSpread = (avgSi / 1000 / cny) * 100
    const currentSpread = (lastSi / 1000 / cny) * 100
    const takeProfit = currentSpread + 1
    const live = calcPositionLivePnl(
      avgSpread,
      currentSpread,
      cnyVolume,
      lotsCny,
      'buy',
      1,
      currentSpread,
    )
    const tp = calcPositionLivePnl(
      avgSpread,
      takeProfit,
      cnyVolume,
      lotsCny,
      'buy',
      1,
      currentSpread,
    )
    const trueLive = lastSi - avgSi
    const trueTp = trueLive + siMoveForSpreadDelta(cny, 1)

    expect(live?.kind).toBe('rub')
    expect(live!.value).toBeCloseTo(trueLive, 4)
    expect(tp!.value).toBeCloseTo(trueTp, 4)
    expect(Math.abs(live!.value)).toBeLessThan(Math.abs((currentSpread - avgSpread) * ((cnyVolume * lotsCny) / 100)))
  })

  it('GLDRUBF×31.1/GOLD: при известном спреде доп. /100 не применяется', () => {
    const goldVolume = (3671.3 / 0.1) * 8.27624
    const lots = 10
    const spread = ((9511.3 * 31.1) / 3671.3) * 100
    expect(resolveArbSpreadPnlDivisor('GLDRUBF*31.1/GOLD-3.27', spread)).toBe(1)
    expect(resolveArbSpreadPnlDivisor('GLDRUBF*31.1/GOLD-3.27')).toBe(100)
    const pointValue = calcSpreadPointValueRub(goldVolume, lots, spread, 1)
    expect(pointValue).toBeCloseTo((goldVolume * lots) / spread, 6)
    expect(pointValue!).toBeGreaterThan(300)
    expect(pointValue!).toBeLessThan(450)
  })
})

/** Ход SI в пунктах котировки на +1 пункт спреда SI/CNY при фиксированном CNY. */
function siMoveForSpreadDelta(cny: number, deltaSpread: number): number {
  return (deltaSpread / 100) * cny * 1000
}
