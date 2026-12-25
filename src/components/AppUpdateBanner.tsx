import { Button } from '@max89701/react-bybit-uikit/button'
import { useAppUpdateAvailable } from '@/hooks/useAppUpdateAvailable'

/**
 * Баннер «доступна новая версия» с кнопкой жёсткого обновления.
 */
export function AppUpdateBanner() {
  const { isUpdateAvailable, reloadWithCacheClear } = useAppUpdateAvailable()

  if (!isUpdateAvailable) {
    return null
  }

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-16 z-[200] flex justify-center px-3 md:bottom-4"
      role="status"
    >
      <div className="pointer-events-auto flex max-w-full items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 text-sm text-card-foreground shadow-lg">
        <span>Доступна новая версия приложения</span>
        <Button type="button" size="sm" onClick={() => void reloadWithCacheClear()}>
          Обновить
        </Button>
      </div>
    </div>
  )
}
