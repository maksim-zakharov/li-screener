import { CASSANDRA_ACCOUNT_KEY, type CassandraAccountData } from '@/api/cassandra.api'
import { cassandraFinRezBoardLabel } from '@/trade/cassandra-trade/cassandra-finrez.signalr'
import { fetchAlorDirect } from '@/api/shared-ws/alor-md-shared-bridge'
import { buildAlorMdPublicBaseUrl } from '@/api/utils/moex-securities-cancellation'

/** Рынок подключения в модалке выбора инструмента. */
export type ScalpMarketKind = 'forts' | 'fond' | 'curr'

/** Категория слева под выбранным подключением. */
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

/** Подключение в левой колонке модалки. */
export interface ScalpConnection {
  /** Стабильный id */
  id: string
  /** Подпись площадки */
  title: string
  /** Короткий рынок: Вал. / Фьюч. / Акц. */
  marketLabel: string
  /** Номер счёта, если есть */
  account: string
  /** Рынок каталога */
  market: ScalpMarketKind
}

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
  const recentIndex = new Map(params.recent.map((symbol, index) => [symbol.toUpperCase(), index]))

  const filtered = params.rows.filter((row) => {
    if (params.category !== 'all') {
      if (params.category === 'FUT') {
        // FUT — все фьючерсы, включая индексные.
      } else if (row.category !== params.category) {
        return false
      }
    }
    if (params.listTab === 'favorites' && !params.favorites.has(row.symbol.toUpperCase())) {
      return false
    }
    if (params.listTab === 'recent' && !recentIndex.has(row.symbol.toUpperCase())) {
      return false
    }
    if (!needle) return true
    const haystack = `${row.symbol} ${row.fullName} ${row.underlying}`.toLowerCase()
    return haystack.includes(needle)
  })

  if (params.listTab === 'recent') {
    return filtered.sort((a, b) => {
      const ai = recentIndex.get(a.symbol.toUpperCase()) ?? 9999
      const bi = recentIndex.get(b.symbol.toUpperCase()) ?? 9999
      return ai - bi
    })
  }

  return filtered.sort((a, b) => a.symbol.localeCompare(b.symbol, 'en'))
}

/**
 * Подключения: Lite Invest из кэша Cassandra, иначе площадки MOEX.
 */
export function listScalpConnections(): ScalpConnection[] {
  const cassandra = readCachedCassandraAccount()
  const out: ScalpConnection[] = []

  if (cassandra) {
    const seen = new Set<string>()
    for (const pair of cassandra.tradeAccountAndBoardPairs ?? []) {
      const account = String(pair.tradeAccountNumber ?? '').trim()
      const board = Number(pair.board)
      if (!account) continue
      const market = boardToMarket(board)
      const id = `li:${account}:${board}`
      if (seen.has(id)) continue
      seen.add(id)
      out.push({
        id,
        title: 'Lite Invest',
        marketLabel: scalpMarketShortLabel(market, board),
        account,
        market,
      })
    }
  }

  if (out.length === 0) {
    out.push(
      {
        id: 'moex-curr',
        title: 'MOEX',
        marketLabel: 'Валюта',
        account: '',
        market: 'curr',
      },
      {
        id: 'moex-forts',
        title: 'MOEX',
        marketLabel: 'Фьючерсы',
        account: '',
        market: 'forts',
      },
      {
        id: 'moex-fond',
        title: 'MOEX',
        marketLabel: 'Акции',
        account: '',
        market: 'fond',
      },
    )
  }

  return out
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

function scalpMarketShortLabel(market: ScalpMarketKind, board: number): string {
  if (market === 'curr') return 'Вал.'
  if (market === 'forts') return 'Фьюч.'
  if (board === 0) return 'Акц.'
  return cassandraFinRezBoardLabel(board)
}

function boardToMarket(board: number): ScalpMarketKind {
  if (board === 1) return 'forts'
  if (board === 2) return 'curr'
  return 'fond'
}

function readCachedCassandraAccount(): CassandraAccountData | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(CASSANDRA_ACCOUNT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as CassandraAccountData
    if (!parsed || typeof parsed !== 'object') return null
    if (!Array.isArray(parsed.tradeAccountAndBoardPairs)) return null
    return parsed
  } catch {
    return null
  }
}

async function fetchScalpInstrumentCatalog(market: ScalpMarketKind): Promise<ScalpInstrumentRow[]> {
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
