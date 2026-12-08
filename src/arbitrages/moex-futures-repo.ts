/** Годовая ставка РЕПО Lite Invest / брокера MOEX (площадка «Фьючерсы»). */
export const MOEX_FUTURES_REPO_ANNUAL_RATE = 0.15

/** Дней в году для суточного РЕПО. */
export const MOEX_FUTURES_REPO_DAYS_PER_YEAR = 365

/**
 * База РЕПО фьючерсов: превышение суммарного ГО над депозитом.
 * (Σ КЛ × ГО − Д), не ниже 0.
 */
export function calcFuturesRepoBaseRub(
  totalInitialMarginRub: number,
  depositRub: number,
): number {
  if (!Number.isFinite(totalInitialMarginRub) || totalInitialMarginRub <= 0) {
    return 0
  }
  const deposit =
    Number.isFinite(depositRub) && depositRub > 0 ? depositRub : 0
  return Math.max(0, totalInitialMarginRub - deposit)
}

/**
 * Суточная плата РЕПО за перенос фьючерсов, ₽ (≥ 0).
 * Формула: (КЛ × ГО − Д) × 0,15 / 365.
 */
export function calcFuturesDailyRepoRub(
  totalInitialMarginRub: number,
  depositRub: number,
): number {
  const base = calcFuturesRepoBaseRub(totalInitialMarginRub, depositRub)
  if (!(base > 0)) {
    return 0
  }
  return (base * MOEX_FUTURES_REPO_ANNUAL_RATE) / MOEX_FUTURES_REPO_DAYS_PER_YEAR
}
