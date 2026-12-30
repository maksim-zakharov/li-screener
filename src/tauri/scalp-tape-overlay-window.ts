import { invoke } from '@tauri-apps/api/core'
import {
  SCALP_TWAP_DEFAULT_H,
  SCALP_TWAP_DEFAULT_W,
  SCALP_TWAP_MIN_H,
  SCALP_TWAP_MIN_W,
} from '@/pages/ScalpPage/scalp-chart-layout'
import { hasTauriWindowIpc } from '@/tauri/scalp-twap-overlay-window'

/** Ширина overlay-окна ленты — как у виджета на странице. */
export const SCALP_TAPE_OVERLAY_W = SCALP_TWAP_DEFAULT_W
/** Высота overlay-окна ленты — как у виджета на странице. */
export const SCALP_TAPE_OVERLAY_H = SCALP_TWAP_DEFAULT_H

/** Префикс label always-on-top окна ленты. */
export const SCALP_TAPE_OVERLAY_LABEL_PREFIX = 'scalp-tape-'

/**
 * Label окна ленты. В Tauri допустимы только `a-zA-Z-/:_`.
 */
export function resolveScalpTapeOverlayLabel(symbol: string): string {
  const safe = symbol.trim().replace(/[^A-Za-z0-9_:-]/g, '_')
  return `${SCALP_TAPE_OVERLAY_LABEL_PREFIX}${safe || 'unknown'}`
}

/**
 * URL overlay-страницы ленты (HashRouter).
 */
export function resolveScalpTapeOverlayUrl(
  symbol: string,
  base = typeof import.meta === 'undefined' ? '/' : import.meta.env.BASE_URL,
): string {
  const normalizedBase = base.endsWith('/') ? base : `${base}/`
  return `${normalizedBase}index.html#/scalp-tape?symbol=${encodeURIComponent(symbol.trim())}`
}

/** Размер overlay при открытии из виджета. */
export interface ScalpTapeOverlayOpenSize {
  /** Ширина окна */
  width: number
  /** Высота окна */
  height: number
}

/**
 * Размер нового overlay: как у виджета, не меньше минимума.
 */
export function resolveScalpTapeOverlayOpenSize(
  size?: Partial<ScalpTapeOverlayOpenSize>,
): ScalpTapeOverlayOpenSize {
  return {
    width: Math.max(SCALP_TWAP_MIN_W, Math.round(size?.width ?? SCALP_TAPE_OVERLAY_W)),
    height: Math.max(SCALP_TWAP_MIN_H, Math.round(size?.height ?? SCALP_TAPE_OVERLAY_H)),
  }
}

/**
 * Открывает (или фокусирует) отдельное always-on-top окно ленты поверх других программ.
 * Без Tauri IPC возвращает `false`.
 */
export async function openScalpTapeOverlayWindow(
  symbol: string,
  size?: Partial<ScalpTapeOverlayOpenSize>,
): Promise<boolean> {
  const nextSymbol = symbol.trim()
  if (!nextSymbol || !hasTauriWindowIpc()) {
    return false
  }

  const overlaySize = resolveScalpTapeOverlayOpenSize(size)
  await invoke('open_scalp_tape_overlay', {
    args: {
      symbol: nextSymbol,
      width: overlaySize.width,
      height: overlaySize.height,
    },
  })
  return true
}
