import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  loadVantageStoredSession,
  saveVantageStoredSession,
  VANTAGE_SESSION_KEY,
} from './vantage.api'

describe('vantage stored session', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function stubStorage(initial: Record<string, string> = {}): Map<string, string> {
    const store = new Map<string, string>(Object.entries(initial))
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
    return store
  }

  it('считает сессию валидной по crmUserId и userToken без tradeToken', () => {
    stubStorage({
      [VANTAGE_SESSION_KEY]: JSON.stringify({
        accountId: '',
        crmUserId: '10118298',
        userToken: 'xtoken',
        tradeToken: '',
      }),
    })

    expect(loadVantageStoredSession()).toEqual({
      accountId: '',
      crmUserId: '10118298',
      userToken: 'xtoken',
      tradeToken: '',
    })
  })

  it('отбрасывает сессию без userToken', () => {
    stubStorage({
      [VANTAGE_SESSION_KEY]: JSON.stringify({
        accountId: 'acc',
        crmUserId: '10118298',
        userToken: '',
        tradeToken: 'trade',
      }),
    })

    expect(loadVantageStoredSession()).toBeNull()
  })

  it('сохраняет сессию после логина', () => {
    const store = stubStorage()
    saveVantageStoredSession({
      accountId: 'acc',
      crmUserId: '10118298',
      userToken: 'xtoken',
      tradeToken: 'trade',
    })
    expect(store.get(VANTAGE_SESSION_KEY)).toContain('xtoken')
  })
})
