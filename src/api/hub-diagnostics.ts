/**
 * Диагностика локальных Tauri-хабов: Rust-probe + fetch из WebView.
 */
import { invoke } from '@tauri-apps/api/core'
import { getAlorRefreshToken } from '@/api/alor-client'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Статус строки диагностики. */
export type HubDiagLevel = 'ok' | 'warn' | 'error' | 'pending'

/** Строка хаба с Rust-стороны. */
export interface HubDiagRow {
  /** Стабильный id */
  id: string
  /** Подпись */
  title: string
  /** Base URL уже известен */
  started: boolean
  /** Base URL хаба */
  base: string | null
  /** URL health/probe */
  healthUrl: string | null
  /** Ошибка старта хаба */
  startError: string | null
  /** Rust достучался до health */
  probeOk: boolean
  /** HTTP-статус Rust-probe */
  httpStatus: number | null
  /** Ошибка Rust-probe */
  probeError: string | null
  /** Health JSON без секретов */
  health: Record<string, unknown> | null
}

/** Ответ команды `diagnose_tauri_hubs`. */
export interface HubsDiagResponse {
  /** Хабы процесса */
  hubs: HubDiagRow[]
}

/** Проверка health из WebView. */
export interface HubWebviewProbe {
  /** Fetch завершился ожидаемым статусом */
  ok: boolean
  /** HTTP-статус */
  httpStatus: number | null
  /** Ошибка fetch */
  error: string | null
}

/** Готовая карточка для UI. */
export interface HubDiagCard {
  /** id хаба или `alor_token` */
  id: string
  /** Заголовок */
  title: string
  /** Уровень */
  level: HubDiagLevel
  /** Короткий статус */
  summary: string
  /** Детали */
  details: string[]
}

/** Полный снимок для диалога. */
export interface HubDiagnosticsSnapshot {
  /** Среда */
  tauri: boolean
  /** Карточки */
  cards: HubDiagCard[]
  /** Сырой отчёт для копирования */
  report: string
}

const WEBVIEW_ALIVE: Record<string, readonly number[]> = {
  ctrader: [200],
  bybitfx: [200],
  metatrader: [200],
  vantage: [200],
  alor_trades: [200],
  alor_md: [200, 400, 401, 404],
  cassandra: [200, 401],
  replay: [200],
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value != null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return null
}

function asBool(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null
}

function asNum(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asStr(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

/** Человекочитаемый статус health JSON. */
export function summarizeHubHealth(id: string, health: Record<string, unknown> | null): string {
  if (!health) {
    if (id === 'alor_md' || id === 'cassandra') {
      return 'хаб слушает'
    }
    return 'нет health JSON'
  }
  if (id === 'ctrader') {
    const ready = asBool(health.ready)
    const loggedIn = asBool(health.loggedIn)
    const error = asStr(health.error)
    const accountId = asNum(health.accountId)
    if (ready) {
      return accountId != null ? `подключено · account ${accountId}` : 'подключено'
    }
    if (loggedIn) {
      return error ? `сессия есть · ${error}` : 'сессия есть · подключение…'
    }
    return error ?? 'нет сессии FXPRO — войдите в Настройках'
  }
  if (id === 'bybitfx') {
    const symbols = asNum(health.symbols)
    const ws = asBool(health.ws)
    const parts = [
      symbols != null ? `символов ${symbols}` : 'каталог не загружен',
      ws ? 'WS ок' : 'WS нет',
    ]
    return parts.join(' · ')
  }
  if (id === 'metatrader') {
    const sessions = Array.isArray(health.sessions) ? health.sessions : []
    if (sessions.length === 0) {
      return 'нет MT5-сессий'
    }
    return sessions
      .map((row) => {
        const rec = asRecord(row)
        const broker = asStr(rec?.broker) ?? 'mt5'
        const login = asNum(rec?.login)
        const symbols = asNum(rec?.symbols)
        return `${broker}${login != null ? ` ${login}` : ''}${symbols != null ? ` · ${symbols} симв.` : ''}`
      })
      .join('; ')
  }
  if (id === 'vantage') {
    const loggedIn = asBool(health.loggedIn)
    const symbols = asNum(health.symbols)
    const error = asStr(health.error)
    if (loggedIn) {
      return symbols != null ? `вход ок · символов ${symbols}` : 'вход ок'
    }
    return error ?? 'нет сессии Vantage'
  }
  if (id === 'alor_trades') {
    return asBool(health.auth) ? 'хаб ок · токен задан' : 'хаб ок · токен ещё не передан'
  }
  if (id === 'replay') {
    const source = asStr(health.source)
    return source ? `ок · ${source}` : 'ок'
  }
  if (id === 'cassandra') {
    const loggedIn = asBool(health.loggedIn)
    if (loggedIn === true) {
      return 'сессия есть'
    }
    if (loggedIn === false) {
      return 'нет сессии Cassandra — войдите в Настройках'
    }
    return 'хаб слушает'
  }
  if (id === 'alor_md') {
    return 'хаб слушает'
  }
  return 'ок'
}

/** Уровень карточки по Rust + WebView. */
export function resolveHubLevel(
  row: HubDiagRow,
  webview: HubWebviewProbe | null,
): HubDiagLevel {
  if (row.startError) {
    return 'error'
  }
  if (!row.started) {
    return 'pending'
  }
  if (!row.probeOk) {
    return 'error'
  }
  if (webview && !webview.ok) {
    return 'error'
  }
  if (row.id === 'ctrader') {
    const ready = asBool(row.health?.ready)
    return ready ? 'ok' : 'warn'
  }
  if (row.id === 'bybitfx') {
    const symbols = asNum(row.health?.symbols)
    const ws = asBool(row.health?.ws)
    if (symbols == null || symbols <= 0 || ws === false) {
      return 'warn'
    }
  }
  if (row.id === 'vantage' && asBool(row.health?.loggedIn) === false) {
    return 'warn'
  }
  if (row.id === 'cassandra' && asBool(row.health?.loggedIn) === false) {
    return 'warn'
  }
  if (row.id === 'metatrader') {
    const sessions = Array.isArray(row.health?.sessions) ? row.health.sessions : []
    if (sessions.length === 0) {
      return 'warn'
    }
  }
  return 'ok'
}

function cardDetails(row: HubDiagRow, webview: HubWebviewProbe | null): string[] {
  const details: string[] = []
  if (row.base) {
    details.push(`base: ${row.base}`)
  }
  if (row.healthUrl) {
    details.push(`health: ${row.healthUrl}`)
  }
  if (row.startError) {
    details.push(`старт: ${row.startError}`)
  }
  if (row.httpStatus != null) {
    details.push(`Rust HTTP ${row.httpStatus}`)
  }
  if (row.probeError) {
    details.push(`Rust: ${row.probeError}`)
  }
  if (webview) {
    if (webview.ok) {
      details.push(
        webview.httpStatus != null ? `WebView HTTP ${webview.httpStatus}` : 'WebView ок',
      )
    } else {
      details.push(`WebView: ${webview.error ?? 'fetch не удался'}`)
    }
  }
  const sessionPath = asStr(row.health?.sessionPath)
  if (sessionPath) {
    details.push(`session: ${sessionPath}`)
  }
  return details
}

async function probeWebview(url: string, alive: readonly number[]): Promise<HubWebviewProbe> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 20_000)
  try {
    const resp = await fetch(url, { signal: controller.signal })
    const ok = alive.includes(resp.status)
    return {
      ok,
      httpStatus: resp.status,
      error: ok ? null : `HTTP ${resp.status}`,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, httpStatus: null, error: message }
  } finally {
    window.clearTimeout(timer)
  }
}

function alorTokenCard(): HubDiagCard {
  const token = getAlorRefreshToken()
  if (token) {
    return {
      id: 'alor_token',
      title: 'Alor токен',
      level: 'ok',
      summary: 'refresh token задан',
      details: [],
    }
  }
  return {
    id: 'alor_token',
    title: 'Alor токен',
    level: 'warn',
    summary: 'нет refresh token — MOEX-ноги без котировок',
    details: ['Настройки → вставьте API-ключ Alor'],
  }
}

function formatReport(tauri: boolean, cards: HubDiagCard[]): string {
  const lines = [
    `LI Screener диагностика · ${new Date().toISOString()}`,
    `Tauri: ${tauri ? 'да' : 'нет'}`,
    '',
  ]
  for (const card of cards) {
    lines.push(`[${card.level}] ${card.title}: ${card.summary}`)
    for (const detail of card.details) {
      lines.push(`  ${detail}`)
    }
  }
  return lines.join('\n')
}

/**
 * Собрать диагностику хабов. В браузере без Tauri — только пояснение.
 */
export async function collectHubDiagnostics(): Promise<HubDiagnosticsSnapshot> {
  const tauri = isTauriShell()
  if (!tauri) {
    const cards: HubDiagCard[] = [
      {
        id: 'tauri',
        title: 'Оболочка',
        level: 'warn',
        summary: 'это браузер, локальные хабы FXPRO/BybitFX недоступны',
        details: ['Откройте LI Screener.exe, не сайт GitHub Pages'],
      },
      alorTokenCard(),
    ]
    return { tauri, cards, report: formatReport(false, cards) }
  }

  const raw = await invoke<HubsDiagResponse>('diagnose_tauri_hubs')
  const cards: HubDiagCard[] = [alorTokenCard()]
  const probed = await Promise.all(
    raw.hubs.map(async (row) => {
      const alive = WEBVIEW_ALIVE[row.id] ?? [200]
      const webview = row.healthUrl ? await probeWebview(row.healthUrl, alive) : null
      return { row, webview }
    }),
  )

  for (const { row, webview } of probed) {
    const health = asRecord(row.health)
    const summaryParts = [summarizeHubHealth(row.id, health)]
    if (!row.started) {
      summaryParts.unshift(row.startError ?? 'хаб ещё не запущен')
    } else if (!row.probeOk) {
      summaryParts.unshift(row.probeError ?? 'Rust не достучался до хаба')
    } else if (webview && !webview.ok) {
      summaryParts.unshift('хаб жив, но WebView не достучался до localhost')
    }
    cards.push({
      id: row.id,
      title: row.title,
      level: resolveHubLevel({ ...row, health }, webview),
      summary: summaryParts.filter(Boolean).join(' · '),
      details: cardDetails({ ...row, health }, webview),
    })
  }

  return { tauri, cards, report: formatReport(true, cards) }
}
