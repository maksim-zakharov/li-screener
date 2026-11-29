/**
 * Шаг цены (minstep) из публичного MD Alor.
 */
export async function fetchMoexSecurityMinstep(symbol: string): Promise<number | null> {
  const bare = symbol.replace(/^MOEX:/i, '').trim()
  if (!bare) return null
  try {
    const url = `https://api.alor.ru/md/v2/Securities/MOEX/${encodeURIComponent(bare)}`
    const res = await fetch(url, { headers: { Accept: 'application/json' } })
    if (!res.ok) return null
    const row = (await res.json()) as Record<string, unknown>
    const raw = row.minstep ?? row.minStep ?? row.pricestep ?? row.priceStep
    const n = typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? ''))
    return Number.isFinite(n) && n > 0 ? n : null
  } catch {
    return null
  }
}