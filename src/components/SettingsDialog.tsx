import { useEffect, useState } from 'react'
import { getAlorRefreshToken, setAlorRefreshToken } from '@/api/alor-client'
import { getOiServiceToken, setOiServiceToken } from '@/api/oi-service'
import { AlorTokenSetupGuide } from '@/components/AlorTokenSetupGuide'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface SettingsDialogProps {
  /** Открыта ли модалка */
  open: boolean
  /** Смена open */
  onOpenChange: (open: boolean) => void
}

/**
 * Настройки приложения: Alor refresh token.
 */
export function SettingsDialog({ open, onOpenChange }: SettingsDialogProps) {
  const [tokenDraft, setTokenDraft] = useState(() => getAlorRefreshToken() ?? '')
  const [oiTokenDraft, setOiTokenDraft] = useState(() => getOiServiceToken() ?? '')

  useEffect(() => {
    if (open) {
      setTokenDraft(getAlorRefreshToken() ?? '')
      setOiTokenDraft(getOiServiceToken() ?? '')
    }
  }, [open])

  const hasToken = tokenDraft.trim().length > 0

  const handleSave = () => {
    setAlorRefreshToken(tokenDraft)
    setOiServiceToken(oiTokenDraft)
    onOpenChange(false)
  }

  const handleClear = () => {
    setTokenDraft('')
    setAlorRefreshToken(null)
    setOiTokenDraft('')
    setOiServiceToken(null)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Настройки</DialogTitle>
          <DialogDescription>Токен Alor для загрузки свечей на графике.</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3">
          {!hasToken ? (
            <div className="rounded-md border border-[rgba(166,189,213,0.2)] bg-[rgba(255,255,255,0.02)] px-3 py-3">
              <div className="mb-2 text-xs font-medium text-foreground">Как получить токен</div>
              <AlorTokenSetupGuide />
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor="settings-alor-token">Alor refresh token</Label>
            <Input
              id="settings-alor-token"
              type="password"
              autoComplete="off"
              placeholder="Вставьте refresh token"
              value={tokenDraft}
              onChange={(event) => setTokenDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  handleSave()
                }
              }}
            />
            <p className="text-xs text-muted-foreground">
              Получить refresh token:{' '}
              <a
                href="https://alor.dev/open-api-tokens"
                target="_blank"
                rel="noreferrer"
                className="text-foreground underline underline-offset-2"
              >
                alor.dev/open-api-tokens
              </a>
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="settings-oi-token">AlgoPack API key</Label>
            <Input
              id="settings-oi-token"
              type="password"
              autoComplete="off"
              placeholder="Bearer token для apim.moex.com"
              value={oiTokenDraft}
              onChange={(event) => setOiTokenDraft(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Получить ключ в личном кабинете:{' '}
              <a
                href="https://data.moex.com/personal-account"
                target="_blank"
                rel="noreferrer"
                className="text-foreground underline underline-offset-2"
              >
                data.moex.com/personal-account
              </a>
            </p>
          </div>
        </DialogBody>
        <DialogFooter className="px-5 pb-5">
          <Button type="button" variant="secondary" onClick={handleClear}>
            Очистить
          </Button>
          <Button type="button" onClick={handleSave}>
            Сохранить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
