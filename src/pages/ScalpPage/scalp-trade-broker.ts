import { hasCassandraSession } from '@/api/cassandra.api'

/** Брокер торговли виджета скальпа. Маркетдата всегда с Алора. */
export type ScalpTradeBroker = 'alor' | 'fsr' | 'cassandra'

/** localStorage trade-key FSR (как в smartmoney-client). */
export const FSR_TRADE_KEY_STORAGE = 'fsr-trade-api-key'

/** Последний выбранный брокер в модалке инструмента. */
export const SCALP_TRADE_BROKER_KEY = 'li-screener-scalp-trade-broker'

/** Вариант брокера в выборе инструмента. */
export interface ScalpTradeBrokerOption {
  /** Id */
  id: ScalpTradeBroker
  /** Подпись */
  title: string
  /** Короткая метка в шапке стакана */
  headerLabel: string
  /** Пояснение */
  hint: string
  /** Бейдж слева */
  badge: string
}

const ALOR_OPTION: ScalpTradeBrokerOption = {
  id: 'alor',
  title: 'Алор (только просмотр)',
  headerLabel: 'Алор',
  hint: 'Маркетдата Алор, без торговли',
  badge: 'AL',
}

const FSR_OPTION: ScalpTradeBrokerOption = {
  id: 'fsr',
  title: 'FSR',
  headerLabel: 'FSR',
  hint: 'Маркетдата Алор, торговля FSR',
  badge: 'FSR',
}

const CASSANDRA_OPTION: ScalpTradeBrokerOption = {
  id: 'cassandra',
  title: 'Кассандра',
  headerLabel: 'Кассандра',
  hint: 'Маркетдата Алор, торговля Кассандра',
  badge: 'CS',
}

/**
 * Есть ли сохранённое подключение FSR.
 */
export function hasFsrSession(): boolean {
  if (typeof localStorage === 'undefined') return false
  try {
    return Boolean(localStorage.getItem(FSR_TRADE_KEY_STORAGE)?.trim())
  } catch {
    return false
  }
}

/**
 * Доступные брокеры: Алор всегда, FSR и Кассандра — если подключены.
 */
export function listScalpTradeBrokers(): ScalpTradeBrokerOption[] {
  const out: ScalpTradeBrokerOption[] = [ALOR_OPTION]
  if (hasFsrSession()) out.push(FSR_OPTION)
  if (hasCassandraSession()) out.push(CASSANDRA_OPTION)
  return out
}

/**
 * Подпись брокера для шапки стакана.
 */
export function scalpTradeBrokerHeaderLabel(broker: ScalpTradeBroker): string {
  if (broker === 'fsr') return FSR_OPTION.headerLabel
  if (broker === 'cassandra') return CASSANDRA_OPTION.headerLabel
  return ALOR_OPTION.headerLabel
}

/**
 * Нормализует id брокера; неизвестное значение → Алор.
 */
export function normalizeScalpTradeBroker(raw: unknown): ScalpTradeBroker {
  if (raw === 'fsr' || raw === 'cassandra' || raw === 'alor') return raw
  return 'alor'
}

/**
 * Читает последний выбранный брокер, если он ещё доступен.
 */
export function loadScalpTradeBrokerPreference(
  available: readonly ScalpTradeBrokerOption[] = listScalpTradeBrokers(),
): ScalpTradeBroker {
  if (typeof localStorage === 'undefined') return 'alor'
  try {
    const stored = normalizeScalpTradeBroker(localStorage.getItem(SCALP_TRADE_BROKER_KEY))
    if (available.some((item) => item.id === stored)) return stored
  } catch {
    // ignore
  }
  return available[0]?.id ?? 'alor'
}

/**
 * Запоминает выбранный брокер.
 */
export function saveScalpTradeBrokerPreference(broker: ScalpTradeBroker): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(SCALP_TRADE_BROKER_KEY, broker)
}
