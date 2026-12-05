/** Публичный HL /info. */
const HL_INFO_PUBLIC = 'https://api.hyperliquid.xyz/info'

/** Dev: vite proxy без CORS. */
const HL_INFO_DEV_PROXY = '/hyperliquid-api/info'

/**
 * Base URL для POST /info.
 * В Vite DEV (в т.ч. tauri:dev на :5173) — proxy; в prod — публичный API (CORS *).
 */
export function resolveHyperliquidInfoUrl(): string {
  if (import.meta.env.DEV) {
    return HL_INFO_DEV_PROXY
  }
  return HL_INFO_PUBLIC
}
