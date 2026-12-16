/**
 * Разбор ввода композита: префикс до текущей ноги и фрагмент ноги для поиска.
 */
export function resolveCompositeLegEdit(value: string): {
  /** Всё до текущей ноги, включая завершающий `/` (или '') */
  prefix: string
  /** Сырой текст текущей ноги (может содержать `*factor`) */
  legRaw: string
  /** Строка для поиска инструмента (без `*factor`) */
  searchQuery: string
} {
  const lastSlash = value.lastIndexOf('/')
  const prefix = lastSlash < 0 ? '' : value.slice(0, lastSlash + 1)
  const legRaw = lastSlash < 0 ? value : value.slice(lastSlash + 1)
  const star = legRaw.indexOf('*')
  const searchQuery = (star >= 0 ? legRaw.slice(0, star) : legRaw).trim()
  return { prefix, legRaw, searchQuery }
}

/**
 * Подставляет выбранный символ в текущую ногу, сохраняя `*factor` если был.
 */
export function applyCompositeLegSymbol(value: string, symbol: string): string {
  const trimmedSymbol = symbol.trim()
  if (!trimmedSymbol) {
    return value
  }
  const { prefix, legRaw } = resolveCompositeLegEdit(value)
  const star = legRaw.indexOf('*')
  const factorSuffix = star >= 0 ? legRaw.slice(star) : ''
  return `${prefix}${trimmedSymbol}${factorSuffix}`
}
