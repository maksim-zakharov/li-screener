import propInstruments from '@/arbitrages/data/prop-instruments.json'

/** Коэффициент маржи пропа по умолчанию, если тикера нет в снимке. */
export const PROP_MARGIN_COEFFICIENT_DEFAULT = 1

/** Снимок инструмента пропа. */
interface PropInstrumentItem {
  /** Тикер MOEX (`Si-12.26`, `USDRUBF`) */
  ticker: string
  /** Коэффициент маржи пропа (строка из API) */
  marginCoefficient: string
}

/** Снимок каталога инструментов пропа. */
interface PropInstrumentsSnapshot {
  /** Список инструментов */
  items: PropInstrumentItem[]
}

const snapshot = propInstruments as PropInstrumentsSnapshot

/** ticker.upper → коэффициент маржи пропа. */
const coefficientByTicker = new Map<string, number>()

for (const item of snapshot.items) {
  const ticker = item.ticker.trim().toUpperCase()
  const coef = Number(item.marginCoefficient)
  if (!ticker || !Number.isFinite(coef) || !(coef > 0)) {
    continue
  }
  coefficientByTicker.set(ticker, coef)
}

/**
 * Коэффициент маржи пропа по коду ноги.
 * `SI-3.27` и `Si-3.27` совпадают; неизвестный тикер — 1.
 */
export function resolvePropMarginCoefficient(code: string): number {
  const key = code.replace(/^MOEX:/i, '').trim().toUpperCase()
  if (!key) {
    return PROP_MARGIN_COEFFICIENT_DEFAULT
  }
  return coefficientByTicker.get(key) ?? PROP_MARGIN_COEFFICIENT_DEFAULT
}

/**
 * ГО пропа ₽ на 1 контракт: биржевое ГО × коэффициент маржи.
 * Без биржевого ГО — null.
 */
export function calcPropMoexGoRub(
  exchangeGoRub: number | null | undefined,
  code: string,
): number | null {
  if (exchangeGoRub == null || !(exchangeGoRub > 0) || !Number.isFinite(exchangeGoRub)) {
    return null
  }
  return exchangeGoRub * resolvePropMarginCoefficient(code)
}
