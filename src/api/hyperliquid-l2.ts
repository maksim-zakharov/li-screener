/** Глубина публичного L2 Hyperliquid. */
export const HYPERLIQUID_L2_DEPTH = 20

/** Уровень стакана HL. */
export interface HlBookLevel {
  /** Цена */
  price: number
  /** Объём */
  qty: number
}

/** Снимок стакана HL. */
export interface HlOrderbook {
  bids: HlBookLevel[]
  asks: HlBookLevel[]
}

/** Diff L2: уровни `[bids, asks]` и индексы удалений в предыдущем стакане. */
export interface HyperliquidL2Diff {
  /** Монета */
  coin: string
  /** Время, мс */
  time: number
  /** Добавленные или изменённые уровни */
  levels: [HyperliquidL2LevelUpdate[], HyperliquidL2LevelUpdate[]]
  /** Индексы удалённых уровней в предыдущем стакане */
  removed: [number[], number[]]
}

/** Уровень в diff (`p` цена, `s` объём). */
export interface HyperliquidL2LevelUpdate {
  /** Цена */
  price: number
  /** Объём */
  qty: number
}

/** Разобранное сообщение канала `l2`. */
export type HyperliquidL2Message =
  | { kind: 'snapshot'; coin: string; book: HlOrderbook }
  | { kind: 'diff'; diff: HyperliquidL2Diff }

/**
 * Уровни стороны стакана HL (`px`/`sz` или `p`/`s`).
 */
export function mapHyperliquidBookSide(raw: unknown, desc: boolean): HlBookLevel[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const out: HlBookLevel[] = []
  for (const row of raw) {
    if (row == null || typeof row !== 'object') continue
    const item = row as { px?: unknown; sz?: unknown; p?: unknown; s?: unknown }
    const price = Number(item.px ?? item.p)
    const qty = Number(item.sz ?? item.s)
    if (!(price > 0) || !(qty > 0) || !Number.isFinite(price) || !Number.isFinite(qty)) continue
    out.push({ price, qty })
  }
  return out.sort((a, b) => (desc ? b.price - a.price : a.price - b.price))
}

/**
 * Снимок `WsBook` → стакан.
 */
export function mapHyperliquidL2Snapshot(raw: unknown): { coin: string; book: HlOrderbook } | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const payload = raw as { coin?: unknown; levels?: unknown }
  const coin = String(payload.coin ?? '').trim()
  if (!coin) {
    return null
  }
  const levels = Array.isArray(payload.levels) ? payload.levels : []
  return {
    coin,
    book: {
      bids: mapHyperliquidBookSide(levels[0], true).slice(0, HYPERLIQUID_L2_DEPTH),
      asks: mapHyperliquidBookSide(levels[1], false).slice(0, HYPERLIQUID_L2_DEPTH),
    },
  }
}

function mapDiffUpdates(raw: unknown): HyperliquidL2LevelUpdate[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const out: HyperliquidL2LevelUpdate[] = []
  for (const row of raw) {
    if (row == null || typeof row !== 'object') continue
    const item = row as { p?: unknown; s?: unknown }
    const price = Number(item.p)
    const qty = Number(item.s)
    if (!(price > 0) || !Number.isFinite(price) || !Number.isFinite(qty)) continue
    out.push({ price, qty })
  }
  return out
}

function mapRemovedIndexes(raw: unknown): number[] {
  if (!Array.isArray(raw)) {
    return []
  }
  return raw
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value >= 0)
}

/**
 * Diff `WsL2Diff` после JSON/decompress.
 */
export function mapHyperliquidL2Diff(raw: unknown): HyperliquidL2Diff | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const payload = raw as { c?: unknown; t?: unknown; l?: unknown; r?: unknown }
  const coin = String(payload.c ?? '').trim()
  if (!coin) {
    return null
  }
  const levels = Array.isArray(payload.l) ? payload.l : []
  const removed = Array.isArray(payload.r) ? payload.r : []
  return {
    coin,
    time: Number(payload.t) || 0,
    levels: [mapDiffUpdates(levels[0]), mapDiffUpdates(levels[1])],
    removed: [mapRemovedIndexes(removed[0]), mapRemovedIndexes(removed[1])],
  }
}

function applySideDiff(
  prev: readonly HlBookLevel[],
  updates: readonly HyperliquidL2LevelUpdate[],
  removed: readonly number[],
  desc: boolean,
): HlBookLevel[] {
  const next = prev.map((level) => ({ ...level }))
  const indexes = [...new Set(removed)].sort((a, b) => b - a)
  for (const index of indexes) {
    if (index < next.length) {
      next.splice(index, 1)
    }
  }
  for (const update of updates) {
    const existing = next.findIndex((level) => level.price === update.price)
    if (!(update.qty > 0)) {
      if (existing >= 0) {
        next.splice(existing, 1)
      }
      continue
    }
    if (existing >= 0) {
      next[existing] = { price: update.price, qty: update.qty }
    } else {
      next.push({ price: update.price, qty: update.qty })
    }
  }
  return next
    .filter((level) => level.price > 0 && level.qty > 0)
    .sort((a, b) => (desc ? b.price - a.price : a.price - b.price))
    .slice(0, HYPERLIQUID_L2_DEPTH)
}

/**
 * Применяет diff: сначала удаления по индексам предыдущего стакана, затем upsert по цене.
 */
export function applyHyperliquidL2Diff(book: HlOrderbook, diff: HyperliquidL2Diff): HlOrderbook {
  return {
    bids: applySideDiff(book.bids, diff.levels[0], diff.removed[0], true),
    asks: applySideDiff(book.asks, diff.levels[1], diff.removed[1], false),
  }
}

/**
 * Base64 + raw DEFLATE (`c` в `l2` / `fastAssetCtxs`).
 */
export async function decodeHyperliquidCompressedJson(payload: string): Promise<unknown> {
  const binary = Uint8Array.from(atob(payload), (ch) => ch.charCodeAt(0))
  const stream = new Blob([binary]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const text = await new Response(stream).text()
  return JSON.parse(text) as unknown
}

/**
 * Кадр канала `l2`: `{ s }`, `{ u }` или сжатый `{ c }`.
 */
export async function parseHyperliquidL2Message(data: unknown): Promise<HyperliquidL2Message | null> {
  if (!data || typeof data !== 'object') {
    return null
  }
  const payload = data as { s?: unknown; u?: unknown; c?: unknown }
  if (payload.s != null) {
    const snapshot = mapHyperliquidL2Snapshot(payload.s)
    return snapshot ? { kind: 'snapshot', coin: snapshot.coin, book: snapshot.book } : null
  }
  if (payload.u != null) {
    const diff = mapHyperliquidL2Diff(payload.u)
    return diff ? { kind: 'diff', diff } : null
  }
  if (typeof payload.c === 'string' && payload.c) {
    const decoded = await decodeHyperliquidCompressedJson(payload.c)
    const diff = mapHyperliquidL2Diff(decoded)
    return diff ? { kind: 'diff', diff } : null
  }
  return null
}
