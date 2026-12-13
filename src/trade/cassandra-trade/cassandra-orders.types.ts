/** Заявка из хаба Order */
export interface CassandraHubOrder {
  sn?: string
  s?: string
  p?: number
  priceOrder?: number
  decimals?: number
  volumeActive?: number
  d?: number
  [key: string]: unknown
}

/** Групповая заявка */
export interface CassandraHubGroupOrder {
  sn?: string
  s?: string
  p?: number
  priceOrder?: number
  decimals?: number
  volumeActive?: number
  d?: number
  [key: string]: unknown
}
