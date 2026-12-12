import type { EntityId, IChartWidgetApi } from '@/assets/charting_library'
import { getAlertPositionLineText, type Alert } from '@/stores/alerts'

/** LINESTYLE_DASHED в charting_library. */
const LINE_STYLE_DASHED = 2

/**
 * Рисует horizontal_line алерта (белый пунктир).
 * Можно драгать; с графика не сохраняется и скрыта из дерева объектов.
 */
export async function createAlertPositionLine(
  chart: IChartWidgetApi,
  alert: Alert,
): Promise<EntityId | null> {
  if (!Number.isFinite(alert.price) || alert.price <= 0) {
    return null
  }

  try {
    return await chart.createShape(
      { price: alert.price },
      {
        shape: 'horizontal_line',
        text: getAlertPositionLineText(alert),
        lock: false,
        disableSelection: false,
        disableSave: true,
        disableUndo: true,
        showInObjectsTree: false,
        overrides: {
          linecolor: '#FFFFFF',
          linewidth: 1,
          linestyle: LINE_STYLE_DASHED,
          showPrice: true,
          textcolor: '#FFFFFF',
        },
      },
    )
  } catch (error) {
    console.warn('Не удалось отрисовать линию алерта на графике', alert, error)
    return null
  }
}
