/** Каталог ГО + объём контракта FORTS с ISS (кэш + single-flight). */

import { fetchMoexIssJson } from '@/arbitrages/moex-iss-url'
import { MOEX_SPREAD_MULTIPLE } from '@/chart/alor-spread'

const CACHE_TTL_MS = 5 * 60_000

interface MoexIssSecuritiesTablePayload {
  securities?: {
    columns?: string[]
    data?: unknown[][]
  }
}

/** Каталог FORTS: ГО и объём 1 контракта. */
export interface MoexIssFortsCatalog {
  /** SHORTNAME/SECID → ГО ₽ */
  marginByKey: Map<string, number>
  /** SHORTNAME/SECID → объём 1 контракта ₽ (settle/minstep×stepprice) */
  volumeByKey: Map<string, number>
}

let catalogCache: (MoexIssFortsCatalog & { expiresAt: number }) | null = null
let inflight: Promise<MoexIssFortsCatalog> | null = null

/** Нормализация тикера для lookup ISS. */
export function normalizeIssShortname(symbol: string): string {
  return symbol.replace(/^MOEX:/i, '').trim().toUpperCase()
}

function buildIssPath(): string {
  const params = new URLSearchParams({
    'iss.meta': 'off',
    'iss.only': 'securities',
    'securities.columns': 'SECID,SHORTNAME,INITIALMARGIN,PREVSETTLEPRICE,MINSTEP,STEPPRICE',
  })
  return `/iss/engines/futures/markets/forts/securities.json?${params.toString()}`
}

function putKey(map: Map<string, number>, raw: string, value: number): void {
  const key = normalizeIssShortname(raw)
  if (key) {
    map.set(key, value)
  }
}

function parseCatalog(payload: MoexIssSecuritiesTablePayload): MoexIssFortsCatalog {
  const marginByKey = new Map<string, number>()
  const volumeByKey = new Map<string, number>()
  const columns = payload.securities?.columns ?? []
  const rows = payload.securities?.data ?? []
  const shortIdx = columns.indexOf('SHORTNAME')
  const secidIdx = columns.indexOf('SECID')
  const marginIdx = columns.indexOf('INITIALMARGIN')
  const settleIdx = columns.indexOf('PREVSETTLEPRICE')
  const minstepIdx = columns.indexOf('MINSTEP')
  const steppriceIdx = columns.indexOf('STEPPRICE')

  for (const row of rows) {
    if (!Array.isArray(row)) {
      continue
    }
    const shortname = shortIdx >= 0 ? String(row[shortIdx] ?? '').trim() : ''
    const secid = secidIdx >= 0 ? String(row[secidIdx] ?? '').trim() : ''
    if (!shortname && !secid) {
      continue
    }

    if (marginIdx >= 0) {
      const margin = Number(row[marginIdx])
      if (Number.isFinite(margin) && margin > 0) {
        if (shortname) putKey(marginByKey, shortname, margin)
        if (secid) putKey(marginByKey, secid, margin)
      }
    }

    if (settleIdx >= 0 && minstepIdx >= 0 && steppriceIdx >= 0) {
      const settle = Number(row[settleIdx])
      const minstep = Number(row[minstepIdx])
      const stepprice = Number(row[steppriceIdx])
      if (settle > 0 && minstep > 0 && stepprice > 0) {
        const volume = (settle / minstep) * stepprice
        if (Number.isFinite(volume) && volume > 0) {
          if (shortname) putKey(volumeByKey, shortname, volume)
          if (secid) putKey(volumeByKey, secid, volume)
        }
      }
    }
  }

  return { marginByKey, volumeByKey }
}

/**
 * Каталог FORTS: ГО + объём контракта.
 */
export async function fetchMoexIssFortsCatalog(): Promise<MoexIssFortsCatalog> {
  const now = Date.now()
  if (catalogCache && catalogCache.expiresAt > now) {
    return catalogCache
  }
  if (inflight) {
    return inflight
  }

  inflight = fetchMoexIssJson<MoexIssSecuritiesTablePayload>(buildIssPath())
    .then((payload) => {
      const catalog = parseCatalog(payload)
      if (catalog.marginByKey.size === 0) {
        throw new Error('MOEX ISS: пустой каталог ГО')
      }
      catalogCache = { ...catalog, expiresAt: Date.now() + CACHE_TTL_MS }
      inflight = null
      return catalog
    })
    .catch((error: unknown) => {
      inflight = null
      throw error
    })

  return inflight
}

/** @deprecated используйте fetchMoexIssFortsCatalog */
export async function fetchMoexIssMarginMap(): Promise<Map<string, number>> {
  const catalog = await fetchMoexIssFortsCatalog()
  return catalog.marginByKey
}

/**
 * ГО ₽ на 1 контракт.
 */
export async function lookupMoexIssMarginRub(symbol: string): Promise<number | null> {
  const key = normalizeIssShortname(symbol)
  if (!key) {
    return null
  }
  const catalog = await fetchMoexIssFortsCatalog()
  return catalog.marginByKey.get(key) ?? null
}

/**
 * Объём 1 контракта ₽ (settle/minstep×stepprice).
 */
export async function lookupMoexIssContractVolumeRub(symbol: string): Promise<number | null> {
  const key = normalizeIssShortname(symbol)
  if (!key) {
    return null
  }
  const catalog = await fetchMoexIssFortsCatalog()
  return catalog.volumeByKey.get(key) ?? null
}

/**
 * Доп. делитель PnL для GLDRUBF×31.1 / GOLD при старом масштабе /100.
 * При делении на текущий спред не нужен: спред GLD/GOLD уже ~8000.
 */
export const ARB_GLD_GOLD_PNL_DIVISOR = 100

/**
 * Делитель PnL по тикеру спреда (1 — без доп. масштаба).
 * GLDRUBF + GOLD-* → /100 только если стоимость пункта считается от оси ×100,
 * а не от текущего уровня спреда.
 */
export function resolveArbSpreadPnlDivisor(ticker: string, spreadLevel?: number | null): number {
  if (spreadLevel != null && Number.isFinite(spreadLevel) && spreadLevel > 0) {
    return 1
  }
  const parts = ticker
    .replace(/^MOEX:/i, '')
    .split('/')
    .map((part) => {
      const stripped = part.trim().toUpperCase()
      const star = stripped.indexOf('*')
      return star > 0 ? stripped.slice(0, star).trim() : stripped
    })
    .filter(Boolean)
  const hasGld = parts.some((code) => code === 'GLDRUBF')
  const hasGold = parts.some((code) => code === 'GOLD' || /^GOLD-\d/i.test(code))
  return hasGld && hasGold ? ARB_GLD_GOLD_PNL_DIVISOR : 1
}

/**
 * ₽ за 1 пункт спреда: volume×lots / уровень [/ pnlDivisor].
 * Уровень — текущий спред (SI/USDRUBF ≈100, SI/CNY ≈670, GLD/GOLD ≈8000).
 * Без уровня — fallback на ось ×100.
 * Референс — обычно последняя нога (GOLD/SILV/USDRUBF/CNY).
 */
export function calcSpreadPointValueRub(
  contractVolumeRub: number | null | undefined,
  lots: number,
  spreadLevel = MOEX_SPREAD_MULTIPLE,
  pnlDivisor = 1,
): number | null {
  if (contractVolumeRub == null || !(contractVolumeRub > 0) || !(lots > 0) || !(spreadLevel > 0)) {
    return null
  }
  const div = pnlDivisor > 0 && Number.isFinite(pnlDivisor) ? pnlDivisor : 1
  return (contractVolumeRub * lots) / spreadLevel / div
}

/**
 * PnL ₽ при движении спреда с current до target (лонг раздвижки).
 */
export function calcSpreadMovePnlRub(
  current: number | null | undefined,
  target: number | null | undefined,
  pointValueRub: number | null | undefined,
): number | null {
  if (
    current == null ||
    target == null ||
    pointValueRub == null ||
    !Number.isFinite(current) ||
    !Number.isFinite(target) ||
    !Number.isFinite(pointValueRub)
  ) {
    return null
  }
  return (target - current) * pointValueRub
}
