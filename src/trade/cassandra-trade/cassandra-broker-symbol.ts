export function normalizeCassandraBareTicker(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toUpperCase()
}

export function cassandraSecurityIdToBare(securityId: string | null | undefined): string {
  const raw = String(securityId ?? '').trim()
  const at = raw.indexOf('@')
  return normalizeCassandraBareTicker(at >= 0 ? raw.slice(0, at) : raw)
}

export function cassandraOrderBareTicker(order: { sn?: string; s?: string }): string {
  return normalizeCassandraBareTicker(order.sn) || cassandraSecurityIdToBare(order.s)
}

export function cassandraOrderMatchesWatchSymbol(
  order: { sn?: string; s?: string },
  watchSymbol: string,
): boolean {
  const bare = cassandraOrderBareTicker(order)
  const watch = normalizeCassandraBareTicker(watchSymbol)
  return Boolean(bare && watch && bare === watch)
}
