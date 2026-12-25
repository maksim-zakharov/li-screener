import { useEffect, useState } from 'react'
import { Trash } from 'lucide-react'
import { getTelegramNotificationsService } from '@/api/telegramNotifications.service'
import { TelegramSetupGuide } from '@/components/TelegramSetupGuide'
import { Button } from '@max89701/react-bybit-uikit/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@max89701/react-bybit-uikit/input'
import { Label } from '@max89701/react-bybit-uikit/label'
import { RadioGroup, RadioGroupItem } from '@max89701/react-bybit-uikit/radio-group'
import { Switch } from '@max89701/react-bybit-uikit/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@max89701/react-bybit-uikit/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@max89701/react-bybit-uikit/tabs'
import {
  underlineTabsListClassName,
  underlineTabTriggerClassName,
} from '@max89701/react-bybit-uikit/underline-tabs'
import { cn } from '@/lib/utils'
import {
  useAlertDraft,
  useAlertsForTicker,
  useAlertsStore,
} from '@/stores/alerts'

interface AlertFormValues {
  /** Тикер оповещения */
  ticker: string
  /** Цена срабатывания */
  price: number | ''
  /** Условие */
  condition: 'lessThen' | 'moreThen'
  /** Триггер */
  trigger: 'once' | 'everyMinute'
  /** Текст сообщения */
  message: string
}

function emptyForm(ticker = '', price: number | '' = ''): AlertFormValues {
  return {
    ticker,
    price,
    condition: 'lessThen',
    trigger: 'once',
    message: '',
  }
}

/**
 * Настройки тикера с графика (плюс на шкале цен).
 * Вкладка «Уведомления» — Telegram bot token / user id и price-алерты.
 */
export function ChartTickerSettingsDialog() {
  const alertDraft = useAlertDraft()
  const tickerForAlerts = alertDraft?.ticker
  const alerts = useAlertsForTicker(tickerForAlerts)
  const addAlert = useAlertsStore((state) => state.addAlert)
  const deleteAlert = useAlertsStore((state) => state.deleteAlert)
  const setAlertEnabled = useAlertsStore((state) => state.setAlertEnabled)
  const closeAlertDialog = useAlertsStore((state) => state.closeAlertDialog)

  const [tab, setTab] = useState('notifications')
  const [form, setForm] = useState<AlertFormValues>(() => emptyForm())
  const [priceError, setPriceError] = useState<string | null>(null)

  const [telegramUserId, setTelegramUserId] = useState<string>(() =>
    typeof localStorage !== 'undefined' ? localStorage.getItem('telegramUserId') || '' : '',
  )
  const [telegramToken, setTelegramToken] = useState<string>(() =>
    typeof localStorage !== 'undefined' ? localStorage.getItem('telegramToken') || '' : '',
  )
  const hasTelegramConfigured = Boolean(telegramUserId.trim() && telegramToken.trim())

  useEffect(() => {
    if (!alertDraft?.ticker) return
    setTab('notifications')
    setPriceError(null)
    setForm(
      emptyForm(
        alertDraft.ticker,
        alertDraft.price != null && Number.isFinite(alertDraft.price) ? alertDraft.price : '',
      ),
    )
  }, [alertDraft])

  const handleTelegramUserIdChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value
    setTelegramUserId(value)
    localStorage.setItem('telegramUserId', value)
  }

  const handleTelegramTokenChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value
    setTelegramToken(value)
    localStorage.setItem('telegramToken', value)
  }

  const handleClose = () => {
    closeAlertDialog()
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const ticker = form.ticker.trim() || alertDraft?.ticker?.trim() || ''
    const price = typeof form.price === 'number' ? form.price : Number.NaN
    if (!ticker || !Number.isFinite(price)) {
      setPriceError('Нужно указать цену')
      return
    }
    setPriceError(null)
    addAlert({
      ticker,
      price,
      condition: form.condition,
      trigger: form.trigger,
      message: form.message.trim() || undefined,
      createdAtMs: Date.now(),
    })
    setForm(emptyForm(ticker, price))
  }

  const handleSendTestMessage = (e: React.MouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    const conditionLabel = form.condition === 'lessThen' ? 'меньше' : 'больше'
    void getTelegramNotificationsService().sendMessage({
      text: form.message || `${form.ticker} Цена ${conditionLabel} чем ${form.price}`,
    })
  }

  return (
    <Dialog open={Boolean(alertDraft)} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="sm:max-w-[720px]" onPointerDownOutside={handleClose}>
        <DialogHeader>
          <DialogTitle>Настройки тикера</DialogTitle>
        </DialogHeader>

        <DialogBody className="overflow-y-auto overscroll-contain max-h-[calc(100dvh-10rem)] sm:max-h-[calc(100dvh-8rem)]">
          <Tabs value={tab} onValueChange={setTab} className="gap-3">
            <TabsList className={cn(underlineTabsListClassName, 'w-full flex-wrap gap-x-4 gap-y-0')}>
              <TabsTrigger value="main" className={underlineTabTriggerClassName}>
                Основное
              </TabsTrigger>
              <TabsTrigger value="notifications" className={underlineTabTriggerClassName}>
                Уведомления
              </TabsTrigger>
            </TabsList>

            <TabsContent value="main" className="space-y-3">
              <div className="space-y-1 text-sm">
                <div className="text-muted-foreground">Тикер</div>
                <div className="font-medium">{alertDraft?.ticker || '—'}</div>
              </div>
              {alertDraft?.price != null && Number.isFinite(alertDraft.price) ? (
                <div className="space-y-1 text-sm">
                  <div className="text-muted-foreground">Цена с графика</div>
                  <div className="font-medium">{alertDraft.price.toFixed(5)}</div>
                </div>
              ) : null}
              <p className="text-sm text-muted-foreground">
                Настройте Telegram-оповещения на вкладке «Уведомления».
              </p>
            </TabsContent>

            <TabsContent value="notifications" className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="telegramUserId">Telegram User ID</Label>
                  <Input
                    id="telegramUserId"
                    type="text"
                    placeholder="ID чата для уведомлений"
                    value={telegramUserId}
                    onChange={handleTelegramUserIdChange}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="telegramToken">Telegram Bot Token</Label>
                  <Input
                    id="telegramToken"
                    type="password"
                    placeholder="Токен бота"
                    value={telegramToken}
                    onChange={handleTelegramTokenChange}
                  />
                </div>
              </div>

              <details className="rounded-md border border-[rgba(166,189,213,0.2)] bg-[rgba(255,255,255,0.02)] px-3 py-2">
                <summary className="cursor-pointer select-none text-xs font-medium text-foreground marker:text-muted-foreground">
                  Как узнать User ID и получить токен бота
                </summary>
                <div className="mt-2 border-t border-[rgba(166,189,213,0.12)] pt-3">
                  <TelegramSetupGuide />
                </div>
              </details>

              {!hasTelegramConfigured ? (
                <p className="text-sm text-muted-foreground">
                  Введите User ID и токен бота — после этого станут доступны настройка оповещений и
                  тест отправки.
                </p>
              ) : (
                <>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[100px]">Тикер</TableHead>
                        <TableHead>Условие</TableHead>
                        <TableHead>Цена</TableHead>
                        <TableHead className="text-right">Триггер</TableHead>
                        <TableHead className="text-right">Активно</TableHead>
                        <TableHead className="text-right">Действия</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {alerts.map((alert, index) => (
                        <TableRow
                          key={`${alert.ticker}-${alert.price}-${alert.condition}-${alert.trigger}-${index}`}
                          className={cn(alert.enabled === false && 'opacity-60')}
                        >
                          <TableCell>{alert.ticker}</TableCell>
                          <TableCell>
                            {alert.condition === 'lessThen' ? 'Меньше' : 'Больше'} чем
                          </TableCell>
                          <TableCell>{alert.price.toFixed(5)}</TableCell>
                          <TableCell className="text-right">
                            {alert.trigger === 'once' ? 'Один раз' : 'Раз в минуту'}
                          </TableCell>
                          <TableCell className="text-right">
                            <Switch
                              checked={alert.enabled !== false}
                              onCheckedChange={(checked) => setAlertEnabled(alert, checked)}
                            />
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-4 w-4 p-0"
                              onClick={() => deleteAlert(alert)}
                            >
                              <Trash />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>

                  <form onSubmit={handleSubmit} className="flex flex-col gap-3">
                    <div className="space-y-3">
                      <Label>Условие</Label>
                      <RadioGroup
                        value={form.condition}
                        onValueChange={(value) =>
                          setForm((prev) => ({
                            ...prev,
                            condition: value as AlertFormValues['condition'],
                          }))
                        }
                        className="flex flex-col gap-2"
                      >
                        <label className="flex items-center gap-3 text-sm font-normal">
                          <RadioGroupItem value="lessThen" />
                          Меньше чем
                        </label>
                        <label className="flex items-center gap-3 text-sm font-normal">
                          <RadioGroupItem value="moreThen" />
                          Больше чем
                        </label>
                      </RadioGroup>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="alert-price">Цена</Label>
                      <Input
                        id="alert-price"
                        type="number"
                        step={0.00001}
                        value={form.price}
                        onChange={(e) => {
                          const raw = e.target.value
                          setForm((prev) => ({
                            ...prev,
                            price: raw === '' ? '' : Number(raw),
                          }))
                          setPriceError(null)
                        }}
                      />
                      {priceError ? <p className="text-sm text-destructive">{priceError}</p> : null}
                    </div>

                    <div className="space-y-3">
                      <Label>Триггер</Label>
                      <RadioGroup
                        value={form.trigger}
                        onValueChange={(value) =>
                          setForm((prev) => ({
                            ...prev,
                            trigger: value as AlertFormValues['trigger'],
                          }))
                        }
                        className="flex flex-col gap-2"
                      >
                        <label className="flex items-center gap-3 text-sm font-normal">
                          <RadioGroupItem value="once" />
                          Один раз
                        </label>
                        <label className="flex items-center gap-3 text-sm font-normal">
                          <RadioGroupItem value="everyMinute" />
                          Раз в минуту
                        </label>
                      </RadioGroup>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="alert-message">Сообщение</Label>
                      <Input
                        id="alert-message"
                        value={form.message}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            message: e.target.value,
                          }))
                        }
                      />
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button type="submit">Добавить</Button>
                      <Button type="button" variant="secondary" onClick={handleSendTestMessage}>
                        Тест
                      </Button>
                    </div>
                  </form>
                </>
              )}
            </TabsContent>
          </Tabs>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
