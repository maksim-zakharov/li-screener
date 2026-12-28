import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  absorbCassandraTokensFromResponse,
  CASSANDRA_ACCESS_OUT_HEADER,
  CASSANDRA_ACCESS_TOKEN_KEY,
  CASSANDRA_EMAIL_KEY,
  CASSANDRA_EXPIRE_AT_KEY,
  CASSANDRA_REFRESH_HEADER,
  CASSANDRA_REFRESH_TOKEN_KEY,
  isCassandraAccessFresh,
} from './cassandra.api'

describe('absorbCassandraTokensFromResponse', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('сохраняет токены из заголовков hub после внутреннего refresh', () => {
    const store = new Map<string, string>([
      [CASSANDRA_ACCESS_TOKEN_KEY, 'old-access'],
      [CASSANDRA_REFRESH_TOKEN_KEY, 'old-refresh'],
    ])
    vi.stubGlobal('window', {
      dispatchEvent: () => true,
    })
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
    })

    const response = new Response('{}', {
      headers: {
        [CASSANDRA_ACCESS_OUT_HEADER]: 'new-access',
        [CASSANDRA_REFRESH_HEADER]: 'new-refresh',
      },
    })
    absorbCassandraTokensFromResponse(response)

    expect(store.get(CASSANDRA_ACCESS_TOKEN_KEY)).toBe('new-access')
    expect(store.get(CASSANDRA_REFRESH_TOKEN_KEY)).toBe('new-refresh')
  })
})

describe('isCassandraAccessFresh', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function stubSession(expireAt: number | null): void {
    const store = new Map<string, string>([
      [CASSANDRA_ACCESS_TOKEN_KEY, 'access'],
      [CASSANDRA_EMAIL_KEY, 'user@example.com'],
    ])
    if (expireAt != null) {
      store.set(CASSANDRA_EXPIRE_AT_KEY, String(expireAt))
    }
    vi.stubGlobal('window', {})
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
    })
  }

  it('считает access свежим, если до истечения больше минуты', () => {
    stubSession(1_000_000)
    expect(isCassandraAccessFresh(900_000)).toBe(true)
  })

  it('считает access устаревшим в последнюю минуту жизни', () => {
    stubSession(1_000_000)
    expect(isCassandraAccessFresh(950_000)).toBe(false)
  })

  it('без expireAt требует Refresh', () => {
    stubSession(null)
    expect(isCassandraAccessFresh(900_000)).toBe(false)
  })
})
