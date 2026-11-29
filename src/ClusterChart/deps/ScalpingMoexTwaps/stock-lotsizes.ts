/** Лотность акции; в li-screener — 1 (без gateway). */
export function stockLotSize(_ticker: string | null | undefined): number {
  return 1
}

export function ensureStockLotsizesLoaded(): Promise<void> {
  return Promise.resolve()
}