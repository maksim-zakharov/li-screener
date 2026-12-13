/**
 * Минимальные хелперы позиций Cassandra (для finrez / стакана).
 */

/**
 * Нормализует номер счёта (00494 → 494).
 */
export function normalizeCassandraAccountNumber(value: string | null | undefined): string {
  const raw = String(value ?? '').trim()
  if (!raw) {
    return ''
  }
  const asNum = Number(raw)
  if (Number.isFinite(asNum)) {
    return String(asNum)
  }
  return raw.replace(/^0+/, '') || '0'
}

/**
 * Знаковый объём: d=1 → short.
 */
export function cassandraSignedVolume(position: { v?: number; d?: number }): number {
  const abs = Math.abs(Number(position.v) || 0)
  return Number(position.d) === 1 ? -abs : abs
}
