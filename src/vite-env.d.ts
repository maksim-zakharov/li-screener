/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

/** Build id, зашитый Vite (`createAppVersionPlugin` + `define`). */
declare const __APP_BUILD_ID__: string

interface ImportMetaEnv {
  /** `1` в Tauri-сборке/dev — OI через Rust invoke, без Vite proxy/PWA. */
  readonly VITE_TAURI?: string
  /** Bearer MOEX AlgoPack (FUTOI/OI); из `.env`, вшивается в бандл. */
  readonly VITE_OI_SERVICE_TOKEN?: string
  /** Origin alor-server gateway (crypto-spreads.com). */
  readonly VITE_ALOR_GATEWAY_ORIGIN?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
