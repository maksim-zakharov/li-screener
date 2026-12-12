/** Оповещение по цене. */
export interface Alert {
  /** Тикер графика / инструмента. */
  ticker: string
  /** Целевая цена. */
  price: number
  /** Условие срабатывания. */
  condition: 'moreThen' | 'lessThen'
  /** Частота уведомления. */
  trigger: 'once' | 'everyMinute'
  /** Текст Telegram-сообщения. */
  message?: string
  /** Включён ли сигнал. */
  enabled?: boolean
  /** Когда создали, ms. */
  createdAtMs?: number
}

/** Черновик для диалога настройки алерта (не persist). */
export interface AlertDraft {
  /** Тикер. */
  ticker?: string
  /** Предзаполненная цена. */
  price?: number
}

/** Persisted-состояние алертов. */
export interface AlertsPersistedState {
  /** Все сохранённые алерты. */
  alerts: Alert[]
}
