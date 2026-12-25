import { deflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import {
  applyHyperliquidL2Diff,
  parseHyperliquidL2Message,
} from '@/api/hyperliquid-l2'

describe('applyHyperliquidL2Diff', () => {
  it('сначала снимает уровни по индексам, потом обновляет цены', () => {
    const next = applyHyperliquidL2Diff(
      {
        bids: [
          { price: 100, qty: 1 },
          { price: 99, qty: 2 },
          { price: 98, qty: 3 },
        ],
        asks: [
          { price: 101, qty: 4 },
          { price: 102, qty: 5 },
        ],
      },
      {
        coin: 'BTC',
        time: 1,
        levels: [
          [
            { price: 100, qty: 1.5 },
            { price: 97, qty: 8 },
          ],
          [{ price: 101.5, qty: 9 }],
        ],
        removed: [[2], [0]],
      },
    )
    expect(next.bids).toEqual([
      { price: 100, qty: 1.5 },
      { price: 99, qty: 2 },
      { price: 97, qty: 8 },
    ])
    expect(next.asks).toEqual([
      { price: 101.5, qty: 9 },
      { price: 102, qty: 5 },
    ])
  })
})

describe('parseHyperliquidL2Message', () => {
  it('читает снимок и сжатый diff', async () => {
    const snapshot = await parseHyperliquidL2Message({
      s: {
        coin: 'BTC',
        time: 1,
        levels: [
          [{ px: '100', sz: '1', n: 1 }],
          [{ px: '101', sz: '2', n: 1 }],
        ],
      },
    })
    expect(snapshot).toEqual({
      kind: 'snapshot',
      coin: 'BTC',
      book: {
        bids: [{ price: 100, qty: 1 }],
        asks: [{ price: 101, qty: 2 }],
      },
    })

    const compressed = deflateRawSync(
      Buffer.from(
        JSON.stringify({
          c: 'BTC',
          t: 2,
          l: [[{ p: '100', s: '3' }], []],
          r: [[], []],
        }),
      ),
    ).toString('base64')
    const diff = await parseHyperliquidL2Message({ c: compressed })
    expect(diff).toEqual({
      kind: 'diff',
      diff: {
        coin: 'BTC',
        time: 2,
        levels: [[{ price: 100, qty: 3 }], []],
        removed: [[], []],
      },
    })
  })
})
