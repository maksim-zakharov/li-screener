import type { CassandraHubOrder } from './cassandra-orders.types'

export function cassandraOrderPrice(order: CassandraHubOrder): number {
  const decimals = Number(order.decimals) || 0
  const steps = Number(order.priceOrder ?? order.p) || 0
  if (decimals > 0) {
    return steps / 10 ** decimals
  }
  return steps
}

export function cassandraOrderSideLabel(order: { d?: number }): 'buy' | 'sell' {
  return Number(order.d) === 1 ? 'sell' : 'buy'
}

export function isCassandraHubOrderWorking(order: CassandraHubOrder): boolean {
  return (Number(order.volumeActive) || 0) > 0
}
