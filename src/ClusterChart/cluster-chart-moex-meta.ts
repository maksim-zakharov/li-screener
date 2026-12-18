import { Exchange } from 'alor-api'
import { ensureAlorAccessToken, getAlorRefreshToken } from '@/api/alor-client'

/** Достаёт положительный minstep из ответа Alor Security. */
function parseMinstep(row: Record<string, unknown>): number | null {
  const raw = row.minstep ?? row.minStep ?? row.pricestep ?? row.priceStep
  const n = typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? ''))
  return Number.isFinite(n) && n > 0 ? n : null
}

/**
 * Полный Security MOEX (Simple) через авторизованный Alor.
 */
export async function getSecurity(symbol: string): Promise<Record<string, unknown> | null> {
  const bare = symbol.replace(/^MOEX:/i, '').trim()
  if (!bare) {
    return null
  }
  if (!getAlorRefreshToken()) {
    return null
  }
  try {
    const api = await ensureAlorAccessToken()
    const row = (await api.instruments.getSecurityByExchangeAndSymbol({
      symbol: bare,
      exchange: Exchange.MOEX,
      format: 'Simple',
    })) as Record<string, unknown>
    return row && typeof row === 'object' ? row : null
  } catch {
    return null
  }
}

/**
 * Шаг цены (minstep) инструмента MOEX.
 * Сначала авторизованный Alor API (публичный MD без токена даёт 401 → дефолт 0.01 на графике).
 */
export async function fetchMoexSecurityMinstep(symbol: string): Promise<number | null> {
  const bare = symbol.replace(/^MOEX:/i, '').trim()
  if (!bare) {
    return null
  }

  const authRow = await getSecurity(bare)
  if (authRow) {
    const step = parseMinstep(authRow)
    if (step != null) {
      return step
    }
  }

  try {
    const url = `https://api.alor.ru/md/v2/Securities/MOEX/${encodeURIComponent(bare)}`
    const { fetchAlorDirect } = await import('@/api/shared-ws/alor-md-shared-bridge')
    const res = await fetchAlorDirect(url, { headers: { Accept: 'application/json' } })
    if (!res.ok) {
      return null
    }
    const row = (await res.json()) as Record<string, unknown>
    return parseMinstep(row)
  } catch {
    return null
  }
}
