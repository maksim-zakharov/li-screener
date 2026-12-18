import { ensureAlorAccessToken } from '@/api/alor-client'
import { fetchAlorDirect } from '@/api/shared-ws/alor-md-shared-bridge'
import { alorSharedRpc } from '@/api/shared-ws/alor-shared-bridge'
import { buildAlorMdPublicBaseUrl } from '@/api/utils/moex-securities-cancellation'

/** Результат поиска инструмента по вхождению. */
export interface MoexInstrumentSearchHit {
  /** Тикер */
  symbol: string
  /** Короткое имя */
  shortname: string
  /** Описание */
  description: string
  /** Тип из MD */
  type: string
}

type SecurityRow = {
  symbol?: string
  shortname?: string
  shortName?: string
  description?: string
  type?: string | null
}

/**
 * Поиск MOEX по вхождению подстроки в symbol / shortname / description.
 */
export async function searchMoexInstrumentsByContains(
  query: string,
  limit = 40,
): Promise<MoexInstrumentSearchHit[]> {
  const q = query.replace(/^MOEX:/i, '').trim()
  if (q.length < 1) return []

  const rows = await fetchMoexSecurityRows(q, Math.max(limit * 3, 80))
  const needle = q.toLowerCase()
  const out: MoexInstrumentSearchHit[] = []
  const seen = new Set<string>()

  for (const row of rows) {
    const symbol = String(row.symbol ?? '').trim()
    if (!symbol) continue
    const key = symbol.toUpperCase()
    if (seen.has(key)) continue

    const shortname = String(row.shortname ?? row.shortName ?? symbol)
    const description = String(row.description ?? shortname)
    const type = String(row.type ?? '')
    const haystack = `${symbol} ${shortname} ${description}`.toLowerCase()
    if (!haystack.includes(needle)) continue

    seen.add(key)
    out.push({ symbol, shortname, description, type })
    if (out.length >= limit) break
  }

  out.sort((a, b) => rankHit(a, needle) - rankHit(b, needle))
  return out
}

async function fetchMoexSecurityRows(query: string, limit: number): Promise<SecurityRow[]> {
  const params = {
    query,
    exchange: 'MOEX' as const,
    limit,
  }

  const shared = alorSharedRpc<SecurityRow[]>('getSecurities', params)
  if (shared) {
    try {
      const rows = await shared
      if (Array.isArray(rows) && rows.length) return rows
    } catch {
      // tab / public fallback
    }
  }

  try {
    const api = await ensureAlorAccessToken()
    const rows = await api.instruments.getSecurities({
      query,
      format: 'Simple',
      exchange: 'MOEX',
      limit,
    })
    if (Array.isArray(rows) && rows.length) {
      return rows as SecurityRow[]
    }
  } catch {
    // public MD fallback
  }

  try {
    const urlParams = new URLSearchParams({
      limit: String(limit),
      exchange: 'MOEX',
      query,
    })
    const res = await fetchAlorDirect(`${buildAlorMdPublicBaseUrl()}/md/v2/Securities?${urlParams}`)
    if (!res.ok) return []
    const json = (await res.json()) as SecurityRow[]
    return Array.isArray(json) ? json : []
  } catch {
    return []
  }
}

function rankHit(hit: MoexInstrumentSearchHit, needle: string): number {
  const symbol = hit.symbol.toLowerCase()
  const shortname = hit.shortname.toLowerCase()
  if (symbol === needle) return 0
  if (symbol.startsWith(needle)) return 1
  if (shortname === needle) return 2
  if (shortname.startsWith(needle)) return 3
  if (symbol.includes(needle)) return 4
  if (shortname.includes(needle)) return 5
  return 6
}
