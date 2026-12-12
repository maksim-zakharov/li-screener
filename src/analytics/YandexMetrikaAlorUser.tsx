import { useEffect } from 'react'
import {
  ALOR_TOKEN_CHANGED_EVENT,
  ensureAlorAccessToken,
  getAlorRefreshToken,
} from '@/api/alor-client'
import { sendAlorUserToYandexMetrika } from '@/analytics/yandex-metrika'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/**
 * При наличии Alor-токена тянет ФИО через clientInfo.getUserInfo и шлёт в Метрику.
 */
export function YandexMetrikaAlorUser() {
  useEffect(() => {
    if (isTauriShell()) return

    let cancelled = false
    let requestId = 0

    const syncAlorUser = async () => {
      const currentRequest = ++requestId
      if (!getAlorRefreshToken()) return

      try {
        const api = await ensureAlorAccessToken()
        if (cancelled || currentRequest !== requestId) return

        const info = await api.clientInfo.getUserInfo()
        if (cancelled || currentRequest !== requestId) return

        const fullName = info?.fullName?.trim()
        if (!fullName) return

        sendAlorUserToYandexMetrika({
          fullName,
          clientId: info.clientId,
        })
      } catch {
        // Токен невалиден / сеть — метрику не блокируем
      }
    }

    void syncAlorUser()

    const onTokenChanged = () => {
      void syncAlorUser()
    }
    window.addEventListener(ALOR_TOKEN_CHANGED_EVENT, onTokenChanged)
    return () => {
      cancelled = true
      window.removeEventListener(ALOR_TOKEN_CHANGED_EVENT, onTokenChanged)
    }
  }, [])

  return null
}
