// @ts-nocheck
/**
 * Ключ интереса screen-подписки: `*` = все тикеры, иначе CSV отсортированных символов.
 */
export function screenSymbolInterestKey(symbols?: readonly string[] | null): string {
  if (!symbols || symbols.length === 0) {
    return '*';
  }
  const normalized = [
    ...new Set(symbols.map((symbol) => symbol.trim()).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));
  return normalized.length > 0 ? normalized.join(',') : '*';
}

/**
 * Union интересов: null = полный поток; иначе список тикеров.
 */
export function resolveWantedScreenSymbols(
  interestCounts: ReadonlyMap<string, number>,
): string[] | null {
  if ((interestCounts.get('*') ?? 0) > 0) {
    return null;
  }
  const wanted = new Set<string>();
  for (const [key, count] of interestCounts) {
    if (count <= 0 || key === '*') continue;
    for (const symbol of key.split(',')) {
      if (symbol) wanted.add(symbol);
    }
  }
  return [...wanted].sort((a, b) => a.localeCompare(b));
}

/** Сравнение двух фильтров (null = все). */
export function screenSymbolsEqual(a: string[] | null, b: string[] | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  if (a.length !== b.length) return false;
  return a.every((symbol, index) => symbol === b[index]);
}
