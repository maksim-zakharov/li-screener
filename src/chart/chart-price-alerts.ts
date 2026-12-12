import { getTelegramNotificationsService } from '@/api/telegramNotifications.service'
import { alertsStoreApi, canonicalizeAlertChartTicker } from '@/stores/alerts'

const ONE_MINUTE_MS = 60_000

/**
 * Проверяет price-алерты по close свечи и шлёт в Telegram.
 * Вызывается из datafeed при каждом live-баре.
 */
export function processChartBarForAlerts(rawTicker: string, close: number): void {
  if (!Number.isFinite(close)) {
    return
  }

  const ticker =
    canonicalizeAlertChartTicker(rawTicker, undefined, rawTicker.trim()) || rawTicker.trim()
  if (!ticker) {
    return
  }

  const telegram = getTelegramNotificationsService()

  alertsStoreApi.getAlertsByTicker(ticker).forEach((alert) => {
    if (alert.condition === 'lessThen' && close < alert.price) {
      void telegram.sendMessage({
        text: alert.message || `${alert.ticker} Цена меньше чем ${alert.price}`,
        ...(alert.trigger === 'everyMinute' && {
          throttleKey: `tg_${alert.ticker}_${alert.price}_lessThen`,
          throttleIntervalMs: ONE_MINUTE_MS,
        }),
      })
      if (alert.trigger === 'once') {
        alertsStoreApi.setAlertEnabled(alert, false)
      }
    }
    if (alert.condition === 'moreThen' && close > alert.price) {
      void telegram.sendMessage({
        text: alert.message || `${alert.ticker} Цена больше чем ${alert.price}`,
        ...(alert.trigger === 'everyMinute' && {
          throttleKey: `tg_${alert.ticker}_${alert.price}_moreThen`,
          throttleIntervalMs: ONE_MINUTE_MS,
        }),
      })
      if (alert.trigger === 'once') {
        alertsStoreApi.setAlertEnabled(alert, false)
      }
    }
  })
}
