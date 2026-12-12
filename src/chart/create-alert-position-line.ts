import type { IChartWidgetApi, IPositionLineAdapter } from '@/assets/charting_library'
import { getAlertPositionLineText, type Alert } from '@/stores/alerts'

/**
 * Рисует линию price-алерта (🔔) на графике TradingView.
 */
export async function createAlertPositionLine(
  chart: IChartWidgetApi,
  alert: Alert,
): Promise<IPositionLineAdapter | null> {
  if (!Number.isFinite(alert.price) || alert.price <= 0) {
    return null
  }

  try {
    const line = await chart.createPositionLine()
    return line
      .setPrice(alert.price)
      .setText(getAlertPositionLineText(alert))
      .setQuantity('🔔')
      .setLineStyle(0)
      .setLineLength(100)
      .setLineColor('#FFF')
  } catch (error) {
    console.warn('Не удалось отрисовать линию алерта на графике', alert, error)
    return null
  }
}
