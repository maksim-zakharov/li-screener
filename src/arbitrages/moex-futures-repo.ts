/** Годовая ставка РЕПО Lite Invest / брокера MOEX (площадка «Фьючерсы»). */
export const MOEX_FUTURES_REPO_ANNUAL_RATE = 0.15

/** Дней в году для суточного РЕПО. */
export const MOEX_FUTURES_REPO_DAYS_PER_YEAR = 365

/**
 * Мин. кратность суммарного ГО к депозиту для начисления РЕПО.
 * Если Σ КЛ×ГО &lt; 5 × Д — РЕПО = 0.
 */
export const MOEX_FUTURES_REPO_MIN_MARGIN_MULTIPLE = 5

/**
 * Начисляется ли РЕПО: суммарное ГО не меньше x5 депозита.
 * При Д ≤ 0 порог не применяется (база = всё ГО).
 */
export function isFuturesRepoApplicable(
  totalInitialMarginRub: number,
  depositRub: number,
): boolean {
  if (!Number.isFinite(totalInitialMarginRub) || totalInitialMarginRub <= 0) {
    return false
  }
  const deposit =
    Number.isFinite(depositRub) && depositRub > 0 ? depositRub : 0
  if (deposit <= 0) {
    return true
  }
  return totalInitialMarginRub >= deposit * MOEX_FUTURES_REPO_MIN_MARGIN_MULTIPLE
}

/**
 * База РЕПО фьючерсов: превышение суммарного ГО над депозитом.
 * (Σ КЛ × ГО − Д), не ниже 0.
 * Если ГО &lt; 5×Д — 0 (РЕПО не начисляется).
 */
export function calcFuturesRepoBaseRub(
  totalInitialMarginRub: number,
  depositRub: number,
): number {
  if (!isFuturesRepoApplicable(totalInitialMarginRub, depositRub)) {
    return 0
  }
  const deposit =
    Number.isFinite(depositRub) && depositRub > 0 ? depositRub : 0
  return Math.max(0, totalInitialMarginRub - deposit)
}

/**
 * Суточная плата РЕПО за перенос фьючерсов, ₽ (≥ 0).
 * Формула: (КЛ × ГО − Д) × 0,15 / 365, если ГО ≥ 5×Д; иначе 0.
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
