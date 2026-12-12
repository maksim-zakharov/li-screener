import dayjs from 'dayjs'

/** Параметры отправки сообщения в Telegram */
export interface SendTelegramMessageParams {
  /** ID чата (берётся из localStorage, если не передан) */
  chatId?: string | null
  /** Текст сообщения */
  text: string
  /** Режим разбора (HTML, Markdown и т.д.) */
  parseMode?: 'HTML' | 'Markdown' | 'MarkdownV2'
  /**
   * Ключ троттлинга: при заданном ключе сообщение не отправляется чаще чем раз в throttleIntervalMs.
   * Используется для режима «Раз в минуту».
   */
  throttleKey?: string
  /** Интервал троттлинга в мс (по умолчанию 60_000 — раз в минуту). */
  throttleIntervalMs?: number
}

/** Время последней отправки по ключу троттлинга */
const lastSentByThrottleKey = new Map<string, number>()

/**
 * Сервис отправки уведомлений в Telegram.
 * Токен и chat_id читаются из localStorage (`telegramToken`, `telegramUserId`).
 */
export class TelegramNotificationsService {
  /** Минимальный интервал между запросами к Bot API, ms. */
  private readonly _minIntervalMs = 100
  /** Время последнего запланированного слота. */
  private _nextSlotAt = 0
  /** Цепочка промисов для сериализации запросов. */
  private _queue: Promise<unknown> = Promise.resolve()

  /**
   * Отправляет сообщение с опциональным троттлингом (режим «Раз в минуту»).
   * @returns ID отправленного сообщения или null
   */
  sendMessage(params: SendTelegramMessageParams): Promise<number | null> {
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('telegramToken') : null
    const chatId =
      params.chatId ?? (typeof localStorage !== 'undefined' ? localStorage.getItem('telegramUserId') : null)

    if (!token || !chatId) {
      return Promise.resolve(null)
    }

    const intervalMs = params.throttleIntervalMs ?? 60_000
    if (params.throttleKey) {
      const now = dayjs().valueOf()
      const last = lastSentByThrottleKey.get(params.throttleKey) ?? 0
      if (now - last < intervalMs) {
        return Promise.resolve(null)
      }
      lastSentByThrottleKey.set(params.throttleKey, now)
    }

    const body: Record<string, string> = {
      chat_id: chatId,
      text: params.text,
    }
    if (params.parseMode) {
      body.parse_mode = params.parseMode
    }

    return this._schedule(async () => {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
      return this._parseMessageId(res)
    })
  }

  private _schedule<T>(fn: () => Promise<T>): Promise<T> {
    const runAt = Math.max(Date.now(), this._nextSlotAt)
    this._nextSlotAt = runAt + this._minIntervalMs
    const delay = Math.max(0, runAt - Date.now())

    const task = this._queue.then(async () => {
      if (delay > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, delay))
      }
      return fn()
    })
    this._queue = task.then(
      () => undefined,
      () => undefined,
    )
    return task
  }

  private async _parseMessageId(res: Response): Promise<number | null> {
    if (!res.ok) {
      return null
    }
    try {
      const data = (await res.json()) as { result?: { message_id?: number } }
      const messageId = data.result?.message_id
      return messageId != null && Number.isFinite(messageId) ? messageId : null
    } catch {
      return null
    }
  }
}

/** Синглтон сервиса Telegram-уведомлений. */
let telegramNotificationsService: TelegramNotificationsService | null = null

/** Возвращает (и при необходимости создаёт) сервис Telegram. */
export function getTelegramNotificationsService(): TelegramNotificationsService {
  if (!telegramNotificationsService) {
    telegramNotificationsService = new TelegramNotificationsService()
  }
  return telegramNotificationsService
}
