import { describe, expect, it } from 'vitest'
import {
  resolveHubLevel,
  summarizeHubHealth,
  type HubDiagRow,
  type HubWebviewProbe,
} from './hub-diagnostics'

function row(partial: Partial<HubDiagRow> & Pick<HubDiagRow, 'id'>): HubDiagRow {
  return {
    title: partial.id,
    started: true,
    base: 'http://127.0.0.1:1',
    healthUrl: 'http://127.0.0.1:1/health',
    startError: null,
    probeOk: true,
    httpStatus: 200,
    probeError: null,
    health: {},
    ...partial,
  }
}

describe('summarizeHubHealth', () => {
  it('просит логин FXPRO без сессии', () => {
    expect(summarizeHubHealth('ctrader', { ready: false, loggedIn: false })).toContain(
      'нет сессии FXPRO',
    )
  })

  it('показывает каталог и WS BybitFX', () => {
    expect(summarizeHubHealth('bybitfx', { symbols: 642, ws: true })).toBe(
      'символов 642 · WS ок',
    )
  })

  it('Cassandra без сессии просит войти', () => {
    expect(summarizeHubHealth('cassandra', { ready: true, loggedIn: false })).toContain(
      'нет сессии Cassandra',
    )
  })

  it('перечисляет MT5-сессии', () => {
    expect(
      summarizeHubHealth('metatrader', {
        sessions: [{ broker: 'alfaforex', login: 1, symbols: 10 }],
      }),
    ).toContain('alfaforex')
  })
})

describe('resolveHubLevel', () => {
  it('ошибка если WebView не достучался при живом хабе', () => {
    const webview: HubWebviewProbe = { ok: false, httpStatus: null, error: 'Failed to fetch' }
    expect(resolveHubLevel(row({ id: 'bybitfx', health: { symbols: 10, ws: true } }), webview)).toBe(
      'error',
    )
  })

  it('warn если FXPRO хаб жив без ready', () => {
    expect(
      resolveHubLevel(row({ id: 'ctrader', health: { ready: false, loggedIn: false } }), {
        ok: true,
        httpStatus: 200,
        error: null,
      }),
    ).toBe('warn')
  })

  it('warn если Cassandra хаб жив без сессии', () => {
    expect(
      resolveHubLevel(row({ id: 'cassandra', health: { ready: true, loggedIn: false } }), {
        ok: true,
        httpStatus: 200,
        error: null,
      }),
    ).toBe('warn')
  })

  it('pending пока хаб не стартовал', () => {
    expect(resolveHubLevel(row({ id: 'bybitfx', started: false, probeOk: false }), null)).toBe(
      'pending',
    )
  })
})
