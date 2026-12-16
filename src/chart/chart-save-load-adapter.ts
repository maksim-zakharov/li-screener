import type {
  ChartData,
  ChartMetaInfo,
  ChartTemplate,
  ChartTemplateContent,
  IExternalSaveLoadAdapter,
  LineToolsAndGroupsLoadRequestContext,
  LineToolsAndGroupsLoadRequestType,
  LineToolsAndGroupsState,
  ResolutionString,
  StudyTemplateData,
  StudyTemplateMetaInfo,
} from '@/assets/charting_library'

/** Ключи localStorage для namespace адаптера. */
interface SaveLoadStorageKeys {
  /** Полный layout JSON. */
  layout: string
  /** Meta layout. */
  layoutMeta: string
  /** Префикс ключей рисунков. */
  lineToolsPrefix: string
  /** Study templates. */
  studyTemplates: string
  /** id чарта по умолчанию. */
  defaultChartId: string
}

function storageKeysForNamespace(namespace?: string): SaveLoadStorageKeys {
  const ns = namespace?.trim()
  if (!ns) {
    return {
      layout: 'li-screener.tv.chart-layout',
      layoutMeta: 'li-screener.tv.chart-meta',
      lineToolsPrefix: 'li-screener.tv.linetools:',
      studyTemplates: 'li-screener.tv.study-templates',
      defaultChartId: 'li-screener-default',
    }
  }
  return {
    layout: `li-screener.tv.${ns}.chart-layout`,
    layoutMeta: `li-screener.tv.${ns}.chart-meta`,
    lineToolsPrefix: `li-screener.tv.${ns}.linetools:`,
    studyTemplates: `li-screener.tv.${ns}.study-templates`,
    defaultChartId: `li-screener-${ns}-default`,
  }
}

interface PersistedLineTools {
  /** Тикер */
  symbol?: string
  /** id → state (null = удалён) */
  sources: [string, unknown][]
  /** id → group */
  groups: [string, unknown][]
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) {
      return fallback
    }
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch (error) {
    console.warn('TV save localStorage:', error)
  }
}

function lineToolsKey(
  prefix: string,
  layoutId: string | undefined,
  chartId: string | number,
  symbol?: string,
): string {
  const layout = (layoutId ?? 'default').trim() || 'default'
  const sym = symbol?.trim().toUpperCase() ?? ''
  return `${prefix}${layout}:${chartId}${sym ? `:${sym}` : ''}`
}

/**
 * Валидный LineToolState для TV `_applyLineToolsAndGroupsDTO`:
 * там `sources.forEach(e => e && r.add(e.state.type))` — при `state === null` падает.
 */
export function isValidLineToolSource(value: unknown): boolean {
  if (value == null || typeof value !== 'object') {
    return false
  }
  const state = (value as { state?: unknown }).state
  if (state == null || typeof state !== 'object') {
    return false
  }
  const type = (state as { type?: unknown }).type
  return typeof type === 'string' && type.length > 0
}

/**
 * Map источников только с валидным `state.type`.
 * Tombstone / битый state нельзя отдавать в _applyLineToolsAndGroupsDTO.
 */
export function mapLineToolSourceEntries(
  entries: Iterable<[string, unknown]> | null | undefined,
): Map<string, unknown> {
  const map = new Map<string, unknown>()
  if (!entries) {
    return map
  }
  for (const [id, value] of entries) {
    if (isValidLineToolSource(value)) {
      map.set(String(id), value)
    }
  }
  return map
}

/** Map групп без null (у групп нет state.type). */
export function mapLineToolGroupEntries(
  entries: Iterable<[string, unknown]> | null | undefined,
): Map<string, unknown> {
  const map = new Map<string, unknown>()
  if (!entries) {
    return map
  }
  for (const [id, value] of entries) {
    if (value != null) {
      map.set(String(id), value)
    }
  }
  return map
}

/** Мержит инкремент TV (null = удалить) в уже сохранённый снимок. */
export function mergePersistedLineTools(
  prev: PersistedLineTools | null,
  state: LineToolsAndGroupsState,
): PersistedLineTools {
  // prev мог содержать null / state:null из старых сохранений — сразу выкидываем.
  const sources = mapLineToolSourceEntries(prev?.sources)
  const groups = mapLineToolGroupEntries(prev?.groups)
  if (state.sources) {
    for (const [id, value] of state.sources.entries()) {
      if (value == null || !isValidLineToolSource(value)) {
        sources.delete(String(id))
      } else {
        sources.set(String(id), value)
      }
    }
  }
  if (state.groups) {
    for (const [id, value] of state.groups.entries()) {
      if (value == null) {
        groups.delete(String(id))
      } else {
        groups.set(String(id), value)
      }
    }
  }
  return {
    symbol: state.symbol ?? prev?.symbol,
    sources: [...sources.entries()].map(([id, value]) => [id, value]),
    groups: [...groups.entries()].map(([id, value]) => [id, value]),
  }
}

/** Десериализует снимок для TV; битые sources не попадают в Map. */
export function deserializeLineTools(
  raw: PersistedLineTools | null,
): Partial<LineToolsAndGroupsState> | null {
  if (!raw) {
    return null
  }
  const sources = mapLineToolSourceEntries(raw.sources)
  const groups = mapLineToolGroupEntries(raw.groups)
  if (sources.size === 0 && groups.size === 0) {
    return null
  }
  return {
    sources: sources as LineToolsAndGroupsState['sources'],
    groups: groups as LineToolsAndGroupsState['groups'],
    symbol: raw.symbol,
  }
}

/**
 * Save/load adapter: layout + рисунки в localStorage (переживают reload).
 * @param namespace — отдельное хранилище (например `oi`), чтобы не пересекаться с основным графиком.
 */
export function createLocalChartSaveLoadAdapter(namespace?: string): IExternalSaveLoadAdapter {
  const keys = storageKeysForNamespace(namespace)
  return {
    async getAllCharts(): Promise<ChartMetaInfo[]> {
      const meta = readJson<ChartMetaInfo | null>(keys.layoutMeta, null)
      return meta ? [meta] : []
    },

    async removeChart(_id: string | number): Promise<void> {
      localStorage.removeItem(keys.layout)
      localStorage.removeItem(keys.layoutMeta)
    },

    async saveChart(chartData: ChartData): Promise<string | number> {
      const id =
        chartData.id != null && String(chartData.id) ? String(chartData.id) : keys.defaultChartId
      const content =
        typeof chartData.content === 'string' ? chartData.content : JSON.stringify(chartData.content ?? chartData)
      writeJson(keys.layout, { id, content })
      const meta: ChartMetaInfo = {
        id,
        name: chartData.name || (namespace ? `li-screener-${namespace}` : 'li-screener'),
        symbol: chartData.symbol || '',
        resolution: (chartData.resolution || '15') as ResolutionString,
        timestamp: Date.now(),
      }
      writeJson(keys.layoutMeta, meta)
      return id
    },

    async getChartContent(chartId: number | string): Promise<string> {
      const saved = readJson<{ id?: string; content?: string } | null>(keys.layout, null)
      if (!saved?.content) {
        return ''
      }
      if (
        saved.id != null &&
        String(saved.id) !== String(chartId) &&
        String(chartId) !== keys.defaultChartId
      ) {
        return saved.content
      }
      return saved.content
    },

    async getAllStudyTemplates(): Promise<StudyTemplateMetaInfo[]> {
      const all = readJson<Record<string, StudyTemplateData>>(keys.studyTemplates, {})
      return Object.keys(all).map((name) => ({ name }))
    },

    async removeStudyTemplate(studyTemplateInfo: StudyTemplateMetaInfo): Promise<void> {
      const all = readJson<Record<string, StudyTemplateData>>(keys.studyTemplates, {})
      delete all[studyTemplateInfo.name]
      writeJson(keys.studyTemplates, all)
    },

    async saveStudyTemplate(studyTemplateData: StudyTemplateData): Promise<void> {
      const all = readJson<Record<string, StudyTemplateData>>(keys.studyTemplates, {})
      all[studyTemplateData.name] = studyTemplateData
      writeJson(keys.studyTemplates, all)
    },

    async getStudyTemplateContent(studyTemplateInfo: StudyTemplateMetaInfo): Promise<string> {
      const all = readJson<Record<string, StudyTemplateData>>(keys.studyTemplates, {})
      return all[studyTemplateInfo.name]?.content ?? ''
    },

    async getDrawingTemplates(_toolName: string): Promise<string[]> {
      return []
    },

    async loadDrawingTemplate(_toolName: string, _templateName: string): Promise<string> {
      return ''
    },

    async removeDrawingTemplate(_toolName: string, _templateName: string): Promise<void> {
      // no-op
    },

    async saveDrawingTemplate(_toolName: string, _templateName: string, _content: string): Promise<void> {
      // no-op
    },

    async getChartTemplateContent(_templateName: string): Promise<ChartTemplate> {
      return null as unknown as ChartTemplate
    },

    async getAllChartTemplates(): Promise<string[]> {
      return []
    },

    async saveChartTemplate(_newName: string, _theme: ChartTemplateContent): Promise<void> {
      // no-op
    },

    async removeChartTemplate(_templateName: string): Promise<void> {
      // no-op
    },

    async saveLineToolsAndGroups(
      layoutId: string | undefined,
      chartId: string | number,
      state: LineToolsAndGroupsState,
    ): Promise<void> {
      const symbol = state.symbol?.trim()
      const key = lineToolsKey(keys.lineToolsPrefix, layoutId, chartId, symbol)
      // Инкрементальный merge: null = tombstone (TV не шлёт полный снимок).
      const prev = readJson<PersistedLineTools | null>(key, null)
      const merged = mergePersistedLineTools(prev, state)
      writeJson(key, merged)
      if (symbol) {
        const fallbackKey = lineToolsKey(keys.lineToolsPrefix, layoutId, chartId)
        const prevFallback = readJson<PersistedLineTools | null>(fallbackKey, null)
        writeJson(fallbackKey, mergePersistedLineTools(prevFallback, state))
      }
    },

    async loadLineToolsAndGroups(
      layoutId: string | undefined,
      chartId: string | number,
      _requestType: LineToolsAndGroupsLoadRequestType,
      requestContext: LineToolsAndGroupsLoadRequestContext,
    ): Promise<Partial<LineToolsAndGroupsState> | null> {
      const symbol = requestContext?.symbol?.trim()
      const candidateKeys = [
        lineToolsKey(keys.lineToolsPrefix, layoutId, chartId, symbol),
        lineToolsKey(keys.lineToolsPrefix, layoutId, chartId),
      ].filter((k, i, arr) => arr.indexOf(k) === i)
      for (const key of candidateKeys) {
        const raw = readJson<PersistedLineTools | null>(key, null)
        const state = deserializeLineTools(raw)
        if (!state) {
          continue
        }
        // Лечим битый снимок (null entry / state:null) — иначе TV снова упадёт на .type.
        const hadCorruptSource = (raw?.sources ?? []).some(([, value]) => !isValidLineToolSource(value))
        const hadNullGroup = (raw?.groups ?? []).some(([, value]) => value == null)
        if (hadCorruptSource || hadNullGroup) {
          writeJson(key, {
            symbol: raw?.symbol,
            sources: [...(state.sources?.entries() ?? [])],
            groups: [...(state.groups?.entries() ?? [])],
          } satisfies PersistedLineTools)
        }
        return state
      }
      return null
    },
  }
}
