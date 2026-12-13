/**
 * Торговые вызовы Cassandra (пока заглушки — торговля из стакана не включена).
 */

export async function placeCassandraLimit(_input: {
  ticker: string
  side: string
  qty: number
  price: number
  decimals?: number
}): Promise<void> {
  throw new Error('Cassandra trade: не подключено в li-screener')
}

export async function cancelCassandraOrdersBySecurityByPrice(_input: {
  ticker: string
  price: number
  decimals?: number
  tradeAccount?: string
}): Promise<void> {
  throw new Error('Cassandra trade: не подключено в li-screener')
}

export async function cancelAllCassandraOrders(_email?: string): Promise<void> {
  throw new Error('Cassandra trade: не подключено в li-screener')
}

export async function fetchCassandraSecurityByTicker(_ticker: string): Promise<null> {
  return null
}

export function resolveCassandraTradeDecimals(_ticker: string, fallback?: number): number {
  return fallback ?? 2
}
