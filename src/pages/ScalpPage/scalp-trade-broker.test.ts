import { afterEach, describe, expect, it, vi } from 'vitest'
import { CASSANDRA_ACCESS_TOKEN_KEY, CASSANDRA_EMAIL_KEY } from '@/api/cassandra.api'
import {
  FSR_TRADE_KEY_STORAGE,
  listScalpTradeBrokers,
  loadScalpTradeBrokerPreference,
  normalizeScalpTradeBroker,
  saveScalpTradeBrokerPreference,
  scalpTradeBrokerHeaderLabel,
  SCALP_TRADE_BROKER_KEY,
} from './scalp-trade-broker'

describe('listScalpTradeBrokers', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function stubStorage(initial: Record<string, string> = {}): Map<string, string> {
    const store = new Map<string, string>(Object.entries(initial))
    vi.stubGlobal('window', { localStorage: undefined })
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
    })
    vi.stubGlobal('window', { localStorage: globalThis.localStorage })
    return store
  }

  it('без подключений оставляет только Алор', () => {
    stubStorage()
    expect(listScalpTradeBrokers().map((item) => item.id)).toEqual(['alor'])
  })

  it('добавляет FSR и Кассандру при живых сессиях', () => {
    stubStorage({
      [FSR_TRADE_KEY_STORAGE]: 'trade-key',
      [CASSANDRA_ACCESS_TOKEN_KEY]: 'access',
      [CASSANDRA_EMAIL_KEY]: 'user@example.com',
    })
    expect(listScalpTradeBrokers().map((item) => item.id)).toEqual(['alor', 'fsr', 'cassandra'])
  })
})

describe('scalp trade broker helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('неизвестный брокер приводит к Алору', () => {
    expect(normalizeScalpTradeBroker('binance')).toBe('alor')
    expect(normalizeScalpTradeBroker('fsr')).toBe('fsr')
  })

  it('шапка стакана показывает короткое имя брокера', () => {
    expect(scalpTradeBrokerHeaderLabel('alor')).toBe('Алор')
    expect(scalpTradeBrokerHeaderLabel('fsr')).toBe('FSR')
    expect(scalpTradeBrokerHeaderLabel('cassandra')).toBe('Кассандра')
  })

  it('сохранённый FSR сбрасывается, если сессии больше нет', () => {
    const store = new Map<string, string>([[SCALP_TRADE_BROKER_KEY, 'fsr']])
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
    })
    expect(loadScalpTradeBrokerPreference()).toBe('alor')
    saveScalpTradeBrokerPreference('alor')
    expect(store.get(SCALP_TRADE_BROKER_KEY)).toBe('alor')
  })
})
