/** Масштаб PnL MOEX: minstep / pricestep из Alor Security. */
export interface MoexPnlScale {
  /** Минимальный шаг цены (minstep) */
  priceStep: number
  /** Стоимость одного шага в ₽ на 1 лот (pricestep) */
  stepPrice: number
}

/**
 * Парсит minstep / pricestep из ответа Alor Security (format=Simple).
 * Fallback: pricestep ≈ lotsize × minstep.
 */
export function parseMoexPnlScaleFromSecurity(
  row: Record<string, unknown> | null | undefined,
): MoexPnlScale | null {
  if (row == null) {
    return null
  }
  const minstepRaw = row.minstep ?? row.minStep
  const pricestepRaw = row.pricestep ?? row.stepPrice
  const lotsizeRaw = row.lotsize ?? row.lotSize
  const priceStep =
    typeof minstepRaw === 'number' ? minstepRaw : Number.parseFloat(String(minstepRaw ?? ''))
  let stepPrice =
    typeof pricestepRaw === 'number' ? pricestepRaw : Number.parseFloat(String(pricestepRaw ?? ''))
  const lotsize =
    typeof lotsizeRaw === 'number' ? lotsizeRaw : Number.parseFloat(String(lotsizeRaw ?? ''))

  if (!Number.isFinite(priceStep) || priceStep <= 0) {
    return null
  }
  if (!Number.isFinite(stepPrice) || stepPrice <= 0) {
    if (Number.isFinite(lotsize) && lotsize > 0) {
      stepPrice = lotsize * priceStep
    }
  }
  if (!Number.isFinite(stepPrice) || stepPrice <= 0) {
    return null
  }
  return { priceStep, stepPrice }
}
