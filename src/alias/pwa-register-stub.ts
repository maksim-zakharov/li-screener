/** Заглушка вместо virtual:pwa-register для Tauri-сборки (PWA отключён). */
export function registerSW(_options?: unknown): () => void {
  return () => undefined
}
