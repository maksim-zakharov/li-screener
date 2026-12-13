export function buildCassandraBrokerOrderId(parts: {
  securityId?: string
  price?: number
  side?: string | number
}): string {
  return `cassandra:${parts.securityId ?? ''}:${parts.price ?? ''}:${parts.side ?? ''}`
}
