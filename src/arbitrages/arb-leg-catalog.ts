import { parseCompositeTicker } from '@/chart/alor-spread'
import type { ArbPair } from '@/arbitrages/arb-pairs'

/** Нога из каталога арбитражей для автокомплита. */
export interface ArbLegCatalogEntry {
  /** Полный код ноги (`BINANCE:XAUUSDT`, `HYPERLIQUID:xyz:GOLD`, `SI-12.26`) */
  code: string
  /** Подпись площадки / источника */
  venue: string
}

/** Известные префиксы внешних площадок в ноге. */
const VENUE_PREFIX_LABELS: ReadonlyArray<{ prefix: string; label: string }> = [
  { prefix: 'HYPERLIQUID:', label: 'Hyperliquid' },
  { prefix: 'BINANCE:', label: 'Binance' },
  { prefix: 'BYBITFX:', label: 'BybitFX' },
  { prefix: 'BYBIT:', label: 'Bybit' },
  { prefix: 'ASTER:', label: 'Aster' },
  { prefix: 'GATEIO:', label: 'Gate' },
  { prefix: 'FXPRO:', label: 'FXPRO' },
  { prefix: 'ALFAFX:', label: 'AlfaFX' },
  { prefix: 'BCSFX:', label: 'BCSFX' },
  { prefix: 'VANTAGE:', label: 'Vantage' },
  { prefix: 'GERCHIK:', label: 'Gerchik' },
]

/**
 * Подпись площадки по коду ноги; MOEX — без внешнего префикса.
 */
export function resolveArbLegVenueLabel(code: string): string {
  const upper = code.trim().toUpperCase()
  for (const item of VENUE_PREFIX_LABELS) {
    if (upper.startsWith(item.prefix)) {
      return item.label
    }
  }
  return 'MOEX'
}

/**
 * Нога с внешней площадкой (CEX / forex-брокер).
 */
export function isExternalArbLegCode(code: string): boolean {
  const upper = code.trim().toUpperCase()
  return VENUE_PREFIX_LABELS.some((item) => upper.startsWith(item.prefix))
}

/**
 * Уникальные ноги из пар арбитража (для автокомплита).
 */
export function buildArbLegCatalog(pairs: readonly ArbPair[]): ArbLegCatalogEntry[] {
  const byCode = new Map<string, ArbLegCatalogEntry>()
  for (const pair of pairs) {
    const legs = parseCompositeTicker(pair.ticker)
    if (!legs) {
      continue
    }
    for (const leg of legs) {
      const code = leg.code.trim()
      if (!code || byCode.has(code)) {
        continue
      }
      byCode.set(code, {
        code,
        venue: resolveArbLegVenueLabel(code),
      })
    }
  }
  return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code, 'en'))
}

/**
 * Фильтр каталога по подстроке (код / bare без префикса / venue).
 */
export function filterArbLegCatalog(
  catalog: readonly ArbLegCatalogEntry[],
  query: string,
  limit = 8,
  options?: {
    /** Только внешние площадки */
    externalOnly?: boolean
  },
): ArbLegCatalogEntry[] {
  const needle = query.trim().toLowerCase()
  if (!needle || limit <= 0) {
    return []
  }
  const externalOnly = options?.externalOnly === true
  const ranked: Array<{ entry: ArbLegCatalogEntry; rank: number }> = []
  for (const entry of catalog) {
    if (externalOnly && !isExternalArbLegCode(entry.code)) {
      continue
    }
    const code = entry.code.toLowerCase()
    const venue = entry.venue.toLowerCase()
    const bare = bareArbLegCode(entry.code).toLowerCase()
    let rank = -1
    if (code === needle || bare === needle) {
      rank = 0
    } else if (code.startsWith(needle) || bare.startsWith(needle)) {
      rank = 1
    } else if (venue.startsWith(needle)) {
      rank = 2
    } else if (code.includes(needle) || bare.includes(needle)) {
      rank = 3
    } else if (venue.includes(needle)) {
      rank = 4
    }
    if (rank < 0) {
      continue
    }
    ranked.push({ entry, rank })
  }
  ranked.sort((a, b) => {
    if (a.rank !== b.rank) {
      return a.rank - b.rank
    }
    return a.entry.code.localeCompare(b.entry.code, 'en')
  })
  return ranked.slice(0, limit).map((item) => item.entry)
}

/**
 * Bare без префикса площадки: `BINANCE:XAUUSDT` → `XAUUSDT`,
 * `HYPERLIQUID:xyz:GOLD` → `xyz:GOLD`.
 */
export function bareArbLegCode(code: string): string {
  const trimmed = code.trim()
  const upper = trimmed.toUpperCase()
  for (const item of VENUE_PREFIX_LABELS) {
    if (upper.startsWith(item.prefix)) {
      return trimmed.slice(item.prefix.length)
    }
  }
  return trimmed
}

/**
 * Запрос похож на внешнюю площадку — MOEX-поиск можно не дергать.
 */
export function looksLikeExternalArbLegQuery(query: string): boolean {
  const q = query.trim().toUpperCase()
  if (!q) {
    return false
  }
  if (VENUE_PREFIX_LABELS.some((item) => item.prefix.startsWith(q) || q.startsWith(item.prefix))) {
    return true
  }
  return (
    q.includes('USDT') ||
    q.includes('_USDT') ||
    q.startsWith('XYZ:') ||
    q.includes(':XYZ:')
  )
}
