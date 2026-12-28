import { listAsterSymbols } from '@/api/aster-futures'
import { listBinanceSymbols } from '@/api/binance-futures'
import { listBybitSymbols } from '@/api/bybit-futures'
import { listEdgexSymbols } from '@/api/edgex-futures'
import { listGateSymbols } from '@/api/gate-futures'
import { fetchHyperliquidPerpDexTickers } from '@/api/perpdex-tickers'
import { fetchAlorDirect } from '@/api/shared-ws/alor-md-shared-bridge'
import { buildAlorMdPublicBaseUrl } from '@/api/utils/moex-securities-cancellation'
import {
  isScalpCryptoMarket,
  scalpSymbolMatchKey,
  type ScalpCryptoVenue,
} from '@/pages/ScalpPage/scalp-crypto'

/** Рынок подключения в модалке выбора инструмента. */
export type ScalpMarketKind = 'forts' | 'fond' | 'curr' | ScalpCryptoVenue

/** Категория слева под выбранным рынком. */
export type ScalpCategoryId = 'all' | 'FUT' | 'IDX' | 'TQBR' | 'CETS'

/** Строка каталога для таблицы «Выбор инструмента». */
export interface ScalpInstrumentRow {
  /** Тикер */
  symbol: string
  /** Полное наименование */
  fullName: string
  /** Базовый актив */
  underlying: string
  /** Экспирация DD.MM.YYYY */
  expirationLabel: string
  /** Стоимость шага цены */
  priceStepValue: number | null
  /** Рынок */
  market: ScalpMarketKind
  /** Категория внутри рынка */
  category: Exclude<ScalpCategoryId, 'all'>
}

/** Рынок в левой колонке модалки. */
export interface ScalpMarketOption {
  /** Рынок каталога */
  market: ScalpMarketKind
  /** Подпись */
  label: string
}

/** Рынки каталога: MOEX и крипта скринера. */
export const SCALP_MARKETS: readonly ScalpMarketOption[] = [
  { market: 'forts', label: 'Фьючерсы' },
  { market: 'fond', label: 'Акции' },
  { market: 'curr', label: 'Валюта' },
  { market: 'binance', label: 'Binance' },
  { market: 'bybit', label: 'Bybit' },
  { market: 'gate', label: 'Gate' },
  { market: 'aster', label: 'Aster' },
  { market: 'edgex', label: 'EdgeX' },
  { market: 'hyperliquid', label: 'Hyperliquid' },
]

/** Сырая строка Alor MD Securities. */
export interface AlorSecurityCatalogRow {
  symbol?: string
  shortname?: string
  description?: string
  type?: string | null
  market?: string
  board?: string
  cfiCode?: string | null
  cancellation?: string | null
  underlyingSymbol?: string | null
  pricestep?: number | null
}

const PAGE_LIMIT = 1000
const MAX_OFFSET = 20_000
const INDEX_UNDERLYINGS = new Set([
  'MIX',
  'RTS',
  'RTSM',
  'IMOEX',
  'MXI',
  'RGBI',
  'MOEXBC',
  'MMI',
  'HOME',
  'IPO',
  'OGI',
  'FNI',
  'CNI',
])

const catalogCache = new Map<ScalpMarketKind, Promise<ScalpInstrumentRow[]>>()
const CATALOG_SESSION_PREFIX = 'li-screener-scalp-catalog-v1:'

/**
 * Форматирует дату экспирации как в CScalp: бессрочные → 01.01.3000.
 */
export function formatScalpExpirationLabel(cancellation: string | null | undefined): string {
  const raw = String(cancellation ?? '').trim()
  if (!raw) return '—'
  const datePart = raw.split('T')[0]?.trim() ?? ''
  if (!datePart) return '—'
  const year = Number.parseInt(datePart.slice(0, 4), 10)
  if (!Number.isFinite(year) || year >= 2100 || datePart.startsWith('9999')) {
    return '01.01.3000'
  }
  const [y, m, d] = datePart.split('-')
  if (!y || !m || !d) return '—'
  return `${d}.${m}.${y}`
}

/**
 * Стоимость шага цены для колонки таблицы.
 */
export function formatScalpPriceStepValue(value: number | null): string {
  if (value == null || !Number.isFinite(value) || value <= 0) return '—'
  return value.toLocaleString('ru-RU', { maximumFractionDigits: 5 })
}

/**
 * Категории левого дерева для рынка.
 */
export function scalpCategoriesForMarket(market: ScalpMarketKind): ScalpCategoryId[] {
  if (isScalpCryptoMarket(market)) return ['all']
  if (market === 'forts') return ['all', 'FUT', 'IDX']
  if (market === 'fond') return ['all', 'TQBR']
  return ['all', 'CETS']
}

/**
 * Подпись категории в дереве.
 */
export function scalpCategoryLabel(category: ScalpCategoryId): string {
  if (category === 'all') return 'Все'
  return category
}

/**
 * Индексный фьючерс FORTS (CFI FFI* или известный базовый индекс).
 */
export function isScalpIndexFuture(row: AlorSecurityCatalogRow): boolean {
  const cfi = String(row.cfiCode ?? '').toUpperCase()
  if (cfi.startsWith('FFI')) return true
  const underlying = String(row.underlyingSymbol ?? '')
    .trim()
    .toUpperCase()
  return INDEX_UNDERLYINGS.has(underlying)
}

/**
 * Фьючерс FORTS без опционов.
 */
export function isScalpFortsFuture(row: AlorSecurityCatalogRow): boolean {
  const board = String(row.board ?? '').toUpperCase()
  const cfi = String(row.cfiCode ?? '').toUpperCase()
  if (board && board !== 'RFUD') return false
  if (cfi.startsWith('O')) return false
  if (cfi.startsWith('FMX')) return false
  if (String(row.type ?? '').toLowerCase().includes('спред')) return false
  return cfi.startsWith('F') || String(row.market ?? '').toUpperCase() === 'FORTS'
}

/**
 * Маппинг строки Alor → строка таблицы выбора.
 */
export function mapAlorRowToScalpInstrument(
  row: AlorSecurityCatalogRow,
  market: ScalpMarketKind,
): ScalpInstrumentRow | null {
  const symbol = String(row.symbol ?? '').trim()
  if (!symbol) return null

  if (market === 'forts' && !isScalpFortsFuture(row)) {
    return null
  }

  const description = String(row.description ?? '').trim()
  const shortname = String(row.shortname ?? '').trim()
  const type = String(row.type ?? '').trim()
  const fullName = description || type || shortname || symbol
  const underlying = String(row.underlyingSymbol ?? '').trim() || symbol
  const stepRaw = row.pricestep
  const priceStepValue =
    typeof stepRaw === 'number' && Number.isFinite(stepRaw) && stepRaw > 0 ? stepRaw : null

  let category: Exclude<ScalpCategoryId, 'all'> = 'FUT'
  if (market === 'fond') category = 'TQBR'
  else if (market === 'curr') category = 'CETS'
  else if (isScalpIndexFuture(row)) category = 'IDX'

  return {
    symbol,
    fullName,
    underlying,
    expirationLabel: formatScalpExpirationLabel(row.cancellation),
    priceStepValue,
    market,
    category,
  }
}

/**
 * Фильтр таблицы: поиск + категория + вкладка Все/Избранное/Последние.
 */
export function filterScalpInstruments(params: {
  rows: readonly ScalpInstrumentRow[]
  query: string
  category: ScalpCategoryId
  listTab: 'all' | 'favorites' | 'recent'
  favorites: ReadonlySet<string>
  recent: readonly string[]
}): ScalpInstrumentRow[] {
  const needle = params.query.trim().toLowerCase()
  const recentIndex = new Map(params.recent.map((symbol, index) => [scalpSymbolMatchKey(symbol), index]))

  const filtered = params.rows.filter((row) => {
    if (params.category !== 'all') {
      if (params.category === 'FUT') {
        // FUT — все фьючерсы, включая индексные.
      } else if (row.category !== params.category) {
        return false
      }
    }
    if (params.listTab === 'favorites' && !params.favorites.has(scalpSymbolMatchKey(row.symbol))) {
      return false
    }
    if (params.listTab === 'recent' && !recentIndex.has(scalpSymbolMatchKey(row.symbol))) {
      return false
    }
    if (!needle) return true
    const haystack = `${row.symbol} ${row.fullName} ${row.underlying}`.toLowerCase()
    return haystack.includes(needle)
  })

  if (params.listTab === 'recent') {
    return filtered.sort((a, b) => {
      const ai = recentIndex.get(scalpSymbolMatchKey(a.symbol)) ?? 9999
      const bi = recentIndex.get(scalpSymbolMatchKey(b.symbol)) ?? 9999
      return ai - bi
    })
  }

  return filtered.sort((a, b) => a.symbol.localeCompare(b.symbol, 'en'))
}

/**
 * Загружает каталог рынка (кэш на сессию).
 */
export function loadScalpInstrumentCatalog(market: ScalpMarketKind): Promise<ScalpInstrumentRow[]> {
  const cached = catalogCache.get(market)
  if (cached) return cached
  const fromSession = readCatalogSession(market)
  if (fromSession) {
    const ready = Promise.resolve(fromSession)
    catalogCache.set(market, ready)
    return ready
  }
  const pending = fetchScalpInstrumentCatalog(market)
    .then((rows) => {
      writeCatalogSession(market, rows)
      return rows
    })
    .catch((error: unknown) => {
      catalogCache.delete(market)
      throw error
    })
  catalogCache.set(market, pending)
  return pending
}

async function fetchScalpInstrumentCatalog(market: ScalpMarketKind): Promise<ScalpInstrumentRow[]> {
  if (isScalpCryptoMarket(market)) {
    return fetchScalpCryptoCatalog(market)
  }
  const sector = market === 'forts' ? 'FORTS' : market === 'fond' ? 'FOND' : 'CURR'
  const raw = await fetchAlorSecuritiesPages(sector)
  const mapped: ScalpInstrumentRow[] = []
  const seen = new Set<string>()
  for (const row of raw) {
    const item = mapAlorRowToScalpInstrument(row, market)
    if (!item) continue
    const key = item.symbol.toUpperCase()
    if (seen.has(key)) continue
    seen.add(key)
    mapped.push(item)
  }
  mapped.sort((a, b) => a.symbol.localeCompare(b.symbol, 'en'))
  return mapped
}

async function fetchScalpCryptoCatalog(market: ScalpCryptoVenue): Promise<ScalpInstrumentRow[]> {
  const items = await listScalpCryptoSymbols(market)
  const mapped: ScalpInstrumentRow[] = []
  const seen = new Set<string>()
  for (const item of items) {
    const row = mapCryptoItemToScalpInstrument(item.symbol, item.description, market)
    if (!row) continue
    const key = scalpSymbolMatchKey(row.symbol)
    if (seen.has(key)) continue
    seen.add(key)
    mapped.push(row)
  }
  mapped.sort((a, b) => a.symbol.localeCompare(b.symbol, 'en'))
  return mapped
}

async function listScalpCryptoSymbols(
  market: ScalpCryptoVenue,
): Promise<Array<{ symbol: string; description: string }>> {
  if (market === 'binance') return listBinanceSymbols()
  if (market === 'bybit') return listBybitSymbols()
  if (market === 'gate') return listGateSymbols()
  if (market === 'aster') return listAsterSymbols()
  if (market === 'edgex') return listEdgexSymbols()
  const tickers = await fetchHyperliquidPerpDexTickers()
  return tickers
    .map((row) => {
      const coin = String(row.rawSymbol ?? row.symbol ?? '').trim()
      if (!coin) return null
      return { symbol: `HYPERLIQUID:${coin}`, description: `${coin} · Hyperliquid` }
    })
    .filter((item): item is { symbol: string; description: string } => item != null)
}

/**
 * Строка каталога крипты из chart-тикера скринера.
 */
export function mapCryptoItemToScalpInstrument(
  symbol: string,
  description: string,
  market: ScalpCryptoVenue,
): ScalpInstrumentRow | null {
  const ticker = symbol.trim()
  if (!ticker) return null
  const bare = ticker.includes(':') ? ticker.slice(ticker.indexOf(':') + 1) : ticker
  return {
    symbol: ticker,
    fullName: description.trim() || ticker,
    underlying: bare,
    expirationLabel: '01.01.3000',
    priceStepValue: null,
    market,
    category: 'FUT',
  }
}

async function fetchAlorSecuritiesPages(sector: 'FORTS' | 'FOND' | 'CURR'): Promise<AlorSecurityCatalogRow[]> {
  const out: AlorSecurityCatalogRow[] = []
  for (let offset = 0; offset <= MAX_OFFSET; offset += PAGE_LIMIT) {
    const batch = await fetchAlorSecuritiesPage(sector, offset)
    out.push(...batch)
    if (batch.length < PAGE_LIMIT) break
    await sleep(120)
  }
  return out
}

async function fetchAlorSecuritiesPage(
  sector: 'FORTS' | 'FOND' | 'CURR',
  offset: number,
): Promise<AlorSecurityCatalogRow[]> {
  const params = new URLSearchParams({
    exchange: 'MOEX',
    sector,
    format: 'Simple',
    limit: String(PAGE_LIMIT),
    offset: String(offset),
  })
  const url = `${buildAlorMdPublicBaseUrl()}/md/v2/Securities?${params.toString()}`

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const res = await fetchAlorDirect(url)
    if (res.status === 429) {
      await sleep(700 * (attempt + 1))
      continue
    }
    if (!res.ok) {
      throw new Error(`Alor Securities HTTP ${res.status}`)
    }
    const json = (await res.json()) as unknown
    return Array.isArray(json) ? (json as AlorSecurityCatalogRow[]) : []
  }
  throw new Error('Alor Securities: слишком много запросов')
}

function readCatalogSession(market: ScalpMarketKind): ScalpInstrumentRow[] | null {
  if (typeof sessionStorage === 'undefined') return null
  try {
    const raw = sessionStorage.getItem(CATALOG_SESSION_PREFIX + market)
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed) || parsed.length === 0) return null
    return parsed as ScalpInstrumentRow[]
  } catch {
    return null
  }
}

function writeCatalogSession(market: ScalpMarketKind, rows: readonly ScalpInstrumentRow[]): void {
  if (typeof sessionStorage === 'undefined') return
  try {
    sessionStorage.setItem(CATALOG_SESSION_PREFIX + market, JSON.stringify(rows))
  } catch {
    // quota
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms)
  })
}
