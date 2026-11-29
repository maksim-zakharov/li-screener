import type { AlorServerSizeHit } from '@/ClusterChart/alor-moex-types'

/** Заглушка server TWAP/sizes (без alor-server WS). */
export const serverTwapsStore = {
  getSnapshot: (): { sizes: readonly AlorServerSizeHit[] } => ({ sizes: [] }),
  subscribe: (_cb: (snap: { sizes: readonly AlorServerSizeHit[] }) => void) => () => undefined,
  acquire: (_interest?: unknown) => undefined,
  release: (_interest?: unknown) => undefined,
}