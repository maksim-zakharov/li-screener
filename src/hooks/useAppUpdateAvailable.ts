import { useCallback, useEffect, useState } from 'react'
import {
  APP_VERSION_POLL_INTERVAL_MS,
  fetchRemoteBuildId,
  getLocalBuildId,
  hasRemoteBuildChanged,
  pingServiceWorkerUpdate,
  reloadAppClearingCaches,
} from '@/app-version'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/**
 * Сравнивает зашитый buildId с `/version.json` сразу и каждые 15 с,
 * пока приложение открыто (без F5 и повторного входа).
 * В Tauri не опрашиваем — десктоп обновляется отдельно.
 */
export function useAppUpdateAvailable(): {
  /** На статике другой билд, чем в текущем JS */
  isUpdateAvailable: boolean
  /** Сброс кэша SW/HTTP и перезагрузка */
  reloadWithCacheClear: () => Promise<void>
} {
  const [isUpdateAvailable, setIsUpdateAvailable] = useState(false)

  useEffect(() => {
    if (isTauriShell()) {
      return
    }

    const localBuildId = getLocalBuildId()
    if (!localBuildId) {
      return
    }

    let cancelled = false

    const check = async () => {
      if (cancelled) {
        return
      }
      try {
        void pingServiceWorkerUpdate()
        const remoteBuildId = await fetchRemoteBuildId(Date.now(), import.meta.env.BASE_URL || '/')
        if (!remoteBuildId || cancelled) {
          return
        }
        if (hasRemoteBuildChanged(localBuildId, remoteBuildId)) {
          setIsUpdateAvailable(true)
        }
      } catch {
        // сеть / 404 старого деплоя без version.json
      }
    }

    void check()
    const timerId = window.setInterval(() => {
      void check()
    }, APP_VERSION_POLL_INTERVAL_MS)

    const onResume = () => {
      void check()
    }
    document.addEventListener('visibilitychange', onResume)
    window.addEventListener('focus', onResume)
    window.addEventListener('online', onResume)

    return () => {
      cancelled = true
      window.clearInterval(timerId)
      document.removeEventListener('visibilitychange', onResume)
      window.removeEventListener('focus', onResume)
      window.removeEventListener('online', onResume)
    }
  }, [])

  const reloadWithCacheClear = useCallback(async () => {
    await reloadAppClearingCaches()
  }, [])

  return { isUpdateAvailable, reloadWithCacheClear }
}
