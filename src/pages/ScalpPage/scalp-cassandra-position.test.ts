import { describe, expect, it } from 'vitest'
import {
  buildScalpCassandraPositionBar,
  resolveScalpCassandraBookPosition,
} from '@/pages/ScalpPage/scalp-cassandra-position'
import type { CassandraHubPosition } from '@/trade/cassandra-trade/cassandra-positions.types'

const gmknLong: CassandraHubPosition = {
  id: 'pos-1',
  ac: '00494',
  s: 'GMKN@TQBR',
  sn: 'GMKN',
  p: 130,
  v: 30,
  d: 0,
}

describe('scalp cassandra position', () => {
  it('находит лонг GMKN по тикеру стакана', () => {
    const mapped = resolveScalpCassandraBookPosition([gmknLong], 'GMKN')
    expect(mapped).toEqual({
      symbol: 'GMKN',
      side: 'buy',
      qty: 30,
      avgPrice: 130,
    })
  })

  it('рисует полосу лонга с плюсовым PnL по bid', () => {
    const mapped = resolveScalpCassandraBookPosition([gmknLong], 'GMKN')
    const bar = buildScalpCassandraPositionBar(
      mapped,
      { bids: [{ price: 132, qty: 10 }], asks: [{ price: 133, qty: 8 }] },
      null,
    )
    expect(bar?.qty).toBe(30)
    expect(bar?.avgPrice).toBe(130)
    expect(bar?.pnl).toBe(60)
  })

  it('для другого тикера позиции нет', () => {
    expect(resolveScalpCassandraBookPosition([gmknLong], 'SBER')).toBeNull()
  })
})
