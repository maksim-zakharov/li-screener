import type { GridSize } from '@max89701/react-bybit-uikit/grid-size-selector'
import {
  CLUSTER_TAB_SYMBOLS,
  resolveClusterTabSymbol,
  type ClusterTabSymbol,
} from '@/pages/cluster-tab-symbols'

const GRID_SIZE_KEY = 'li-screener-clusters-grid-size'
const SYMBOLS_KEY = 'li-screener-clusters-grid-symbols'

/** Максимум строк/столбцов сетки кластеров. */
export const CLUSTERS_MAX_GRID = 3

/** Сетка по умолчанию: один график. */
export const CLUSTERS_DEFAULT_GRID_SIZE: GridSize = { rows: 1, cols: 1 }

/**
 * Ограничивает размер сетки 1…CLUSTERS_MAX_GRID.
 */
export function clampClustersGridSize(size: GridSize): GridSize {
  const rows =
    typeof size.rows === 'number' && Number.isFinite(size.rows)
      ? Math.min(CLUSTERS_MAX_GRID, Math.max(1, Math.floor(size.rows)))
      : CLUSTERS_DEFAULT_GRID_SIZE.rows
  const cols =
    typeof size.cols === 'number' && Number.isFinite(size.cols)
      ? Math.min(CLUSTERS_MAX_GRID, Math.max(1, Math.floor(size.cols)))
      : CLUSTERS_DEFAULT_GRID_SIZE.cols
  return { rows, cols }
}

/**
 * Добивает тикеры ячеек пресетом вкладок «Кластера».
 */
export function padClusterGridSymbols(symbols: readonly string[]): ClusterTabSymbol[] {
  const maxCells = CLUSTERS_MAX_GRID * CLUSTERS_MAX_GRID
  const next: ClusterTabSymbol[] = []
  for (let index = 0; index < maxCells; index += 1) {
    const fallback = CLUSTER_TAB_SYMBOLS[index % CLUSTER_TAB_SYMBOLS.length] ?? CLUSTER_TAB_SYMBOLS[0]
    const raw = symbols[index]
    next.push(raw ? resolveClusterTabSymbol(raw) : fallback)
  }
  return next
}

/**
 * Загружает размер сетки кластеров.
 */
export function loadClustersGridSize(): GridSize {
  try {
    const raw = localStorage.getItem(GRID_SIZE_KEY)
    if (!raw) {
      return { ...CLUSTERS_DEFAULT_GRID_SIZE }
    }
    const parsed = JSON.parse(raw) as Partial<GridSize>
    return clampClustersGridSize({
      rows: typeof parsed.rows === 'number' ? parsed.rows : CLUSTERS_DEFAULT_GRID_SIZE.rows,
      cols: typeof parsed.cols === 'number' ? parsed.cols : CLUSTERS_DEFAULT_GRID_SIZE.cols,
    })
  } catch {
    return { ...CLUSTERS_DEFAULT_GRID_SIZE }
  }
}

/**
 * Сохраняет размер сетки кластеров.
 */
export function saveClustersGridSize(size: GridSize): void {
  localStorage.setItem(GRID_SIZE_KEY, JSON.stringify(clampClustersGridSize(size)))
}

/**
 * Загружает тикеры ячеек сетки кластеров.
 */
export function loadClusterGridSymbols(): ClusterTabSymbol[] {
  try {
    const raw = localStorage.getItem(SYMBOLS_KEY)
    if (!raw) {
      return padClusterGridSymbols([])
    }
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) {
      return padClusterGridSymbols([])
    }
    return padClusterGridSymbols(parsed.map((item) => String(item)))
  } catch {
    return padClusterGridSymbols([])
  }
}

/**
 * Сохраняет тикеры ячеек сетки кластеров.
 */
export function saveClusterGridSymbols(symbols: readonly string[]): void {
  localStorage.setItem(SYMBOLS_KEY, JSON.stringify(padClusterGridSymbols(symbols)))
}
