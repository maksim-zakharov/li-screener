import { WebviewWindow } from '@tauri-apps/api/webviewWindow'
import {
  SCALP_TWAP_DEFAULT_H,
  SCALP_TWAP_DEFAULT_W,
  SCALP_TWAP_MIN_H,
  SCALP_TWAP_MIN_W,
} from '@/pages/ScalpPage/scalp-chart-layout'

/** Ширина overlay-окна TWAP — как у виджета на странице. */
export const SCALP_TWAP_OVERLAY_W = SCALP_TWAP_DEFAULT_W
/** Высота overlay-окна TWAP — как у виджета на странице. */
export const SCALP_TWAP_OVERLAY_H = SCALP_TWAP_DEFAULT_H

/** Префикс label always-on-top окна TWAP. */
export const SCALP_TWAP_OVERLAY_LABEL_PREFIX = 'scalp-twap-'

/**
 * Есть ли runtime IPC Tauri (не только `VITE_TAURI=1` в браузере).
 */
export function hasTauriWindowIpc(): boolean {
  if (typeof window === 'undefined') return false
  const internals = (
    window as typeof window & { __TAURI_INTERNALS__?: { invoke?: unknown } }
  ).__TAURI_INTERNALS__
  return typeof internals?.invoke === 'function'
}

/**
 * Label окна TWAP. В Tauri допустимы только `a-zA-Z-/:_`.
 */
export function resolveScalpTwapOverlayLabel(symbol: string): string {
  const safe = symbol.trim().replace(/[^A-Za-z0-9_:-]/g, '_')
  return `${SCALP_TWAP_OVERLAY_LABEL_PREFIX}${safe || 'unknown'}`
}

/**
 * URL overlay-страницы TWAP (HashRouter).
 */
export function resolveScalpTwapOverlayUrl(
  symbol: string,
  base = typeof import.meta === 'undefined' ? '/' : import.meta.env.BASE_URL,
): string {
  const normalizedBase = base.endsWith('/') ? base : `${base}/`
  return `${normalizedBase}index.html#/scalp-twap?symbol=${encodeURIComponent(symbol.trim())}`
}

/** Размер overlay при открытии из виджета. */
export interface ScalpTwapOverlayOpenSize {
  /** Ширина окна */
  width: number
  /** Высота окна */
  height: number
}

/**
 * Размер нового overlay: как у виджета, не меньше минимума.
 */
export function resolveScalpTwapOverlayOpenSize(
  size?: Partial<ScalpTwapOverlayOpenSize>,
): ScalpTwapOverlayOpenSize {
  return {
    width: Math.max(SCALP_TWAP_MIN_W, Math.round(size?.width ?? SCALP_TWAP_OVERLAY_W)),
    height: Math.max(SCALP_TWAP_MIN_H, Math.round(size?.height ?? SCALP_TWAP_OVERLAY_H)),
  }
}

/**
 * Поднимает уже открытое overlay-окно TWAP.
 */
async function focusScalpTwapOverlayWindow(win: WebviewWindow): Promise<void> {
  await win.unminimize().catch(() => undefined)
  await win.show().catch(() => undefined)
  await win.setAlwaysOnTop(true).catch(() => undefined)
  await win.setFocus().catch(() => undefined)
}

/**
 * Открывает (или фокусирует) отдельное always-on-top окно TWAP поверх других программ.
 * Без Tauri IPC возвращает `false`.
 */
export async function openScalpTwapOverlayWindow(
  symbol: string,
  size?: Partial<ScalpTwapOverlayOpenSize>,
): Promise<boolean> {
  const nextSymbol = symbol.trim()
  if (!nextSymbol || !hasTauriWindowIpc()) {
    return false
  }

  const label = resolveScalpTwapOverlayLabel(nextSymbol)
  const existing = await WebviewWindow.getByLabel(label)
  if (existing) {
    await focusScalpTwapOverlayWindow(existing)
    return true
  }

  const overlaySize = resolveScalpTwapOverlayOpenSize(size)
  return await new Promise<boolean>((resolve, reject) => {
    const win = new WebviewWindow(label, {
      url: resolveScalpTwapOverlayUrl(nextSymbol),
      title: `TWAP ${nextSymbol}`,
      width: overlaySize.width,
      height: overlaySize.height,
      minWidth: SCALP_TWAP_MIN_W,
      minHeight: SCALP_TWAP_MIN_H,
      decorations: false,
      alwaysOnTop: true,
      resizable: true,
      focus: true,
      visible: true,
    })

    void win.once('tauri://created', () => {
      void focusScalpTwapOverlayWindow(win).finally(() => resolve(true))
    })
    void win.once('tauri://error', () => {
      void WebviewWindow.getByLabel(label)
        .then(async (again) => {
          if (again) {
            await focusScalpTwapOverlayWindow(again)
            resolve(true)
            return
          }
          reject(new Error('Не удалось открыть окно TWAP'))
        })
        .catch(() => reject(new Error('Не удалось открыть окно TWAP')))
    })
  })
}
