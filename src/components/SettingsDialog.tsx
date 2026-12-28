import { useCallback, useEffect, useState } from 'react'
import { getAlorRefreshToken, setAlorRefreshToken } from '@/api/alor-client'
import {
  clearCassandraSession,
  ensureCassandraSession,
  fetchCassandraAccount,
  hasCassandraSession,
  loadCassandraEmail,
  loadCassandraPassword,
  loadCassandraTradeAccountNumber,
  loginCassandra,
  saveCassandraTradeAccountNumber,
} from '@/api/cassandra.api'
import {
  getCtraderAuthStatus,
  isCtraderAuthAvailable,
  startCtraderOauthLogin,
  startCtraderOauthLogout,
  type CtraderAuthStatus,
} from '@/api/ctrader-auth'
import {
  ensureMetatraderSession,
  hasMetatraderCredentials,
  isMetatraderAvailable,
  listMetatraderStoredBrokers,
  loadMetatraderAccounts,
  loginMetatrader,
  logoutMetatrader,
  METATRADER_BROKER_PRESETS,
  type MetatraderBroker,
  type MetatraderStoredAccount,
} from '@/api/metatrader.api'
import {
  ensureVantageSession,
  hasVantageCredentials,
  hasVantageSession,
  isVantageAvailable,
  loadVantageBroker,
  loadVantageEmail,
  loadVantagePassword,
  loginVantage,
  logoutVantage,
  type VantageBroker,
} from '@/api/vantage.api'
import { getOiServiceToken, setOiServiceToken } from '@/api/oi-service'
import { isTauriShell } from '@/tauri/is-tauri-shell'
import { notifyCassandraSettingsChanged } from '@/trade/cassandra-trade/useCassandraPositionsSync'
import { AlorTokenSetupGuide } from '@/components/AlorTokenSetupGuide'
import { Button } from '@max89701/react-bybit-uikit/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@max89701/react-bybit-uikit/input'
import { Label } from '@max89701/react-bybit-uikit/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@max89701/react-bybit-uikit/select'

interface SettingsDialogProps {
  /** Открыта ли модалка */
  open: boolean
  /** Смена open */
  onOpenChange: (open: boolean) => void
  /** Открыть диагностику хабов */
  onOpenDiagnostics?: () => void
}

/**
 * Настройки: Alor, AlgoPack, Cassandra, MetaTrader, Vantage, cTrader OAuth (Tauri).
 */
export function SettingsDialog({ open, onOpenChange, onOpenDiagnostics }: SettingsDialogProps) {
  const [tokenDraft, setTokenDraft] = useState(() => getAlorRefreshToken() ?? '')
  const [oiTokenDraft, setOiTokenDraft] = useState(() => getOiServiceToken() ?? '')
  const showCtrader = isCtraderAuthAvailable()
  const [ctraderStatus, setCtraderStatus] = useState<CtraderAuthStatus | null>(null)
  const [ctraderBusy, setCtraderBusy] = useState(false)
  const [ctraderMessage, setCtraderMessage] = useState<string | null>(null)
  const showCassandra = isTauriShell()
  const [cassandraEmail, setCassandraEmail] = useState(() => loadCassandraEmail())
  const [cassandraPassword, setCassandraPassword] = useState(() => loadCassandraPassword())
  const [cassandraBusy, setCassandraBusy] = useState(false)
  const [cassandraMessage, setCassandraMessage] = useState<string | null>(null)
  const [cassandraLoggedIn, setCassandraLoggedIn] = useState(() => hasCassandraSession())
  const [cassandraTradeAccount, setCassandraTradeAccount] = useState(
    () => loadCassandraTradeAccountNumber(),
  )
  const [cassandraAccounts, setCassandraAccounts] = useState<string[]>([])
  const showMetatrader = isMetatraderAvailable()
  const [mtAccounts, setMtAccounts] = useState<MetatraderStoredAccount[]>(() =>
    loadMetatraderAccounts(),
  )
  const [mtBroker, setMtBroker] = useState<MetatraderBroker>('alfaforex')
  const [mtLogin, setMtLogin] = useState('')
  const [mtPassword, setMtPassword] = useState('')
  const [mtBusy, setMtBusy] = useState(false)
  const [mtMessage, setMtMessage] = useState<string | null>(null)
  const mtConnectedBrokers = mtAccounts.map((a) => a.broker)
  const mtAvailableBrokers = (
    Object.keys(METATRADER_BROKER_PRESETS) as MetatraderBroker[]
  ).filter((b) => !mtConnectedBrokers.includes(b))
  const showVantage = isVantageAvailable()
  const [vantageBroker, setVantageBroker] = useState<VantageBroker>(() => loadVantageBroker())
  const [vantageEmail, setVantageEmail] = useState(() => loadVantageEmail())
  const [vantagePassword, setVantagePassword] = useState(() => loadVantagePassword())
  const [vantageBusy, setVantageBusy] = useState(false)
  const [vantageMessage, setVantageMessage] = useState<string | null>(null)
  const [vantageLoggedIn, setVantageLoggedIn] = useState(() => hasVantageSession())

  const refreshCtraderStatus = useCallback(async () => {
    if (!showCtrader) {
      return
    }
    try {
      const status = await getCtraderAuthStatus()
      setCtraderStatus(status)
    } catch (error) {
      setCtraderStatus(null)
      setCtraderMessage(error instanceof Error ? error.message : String(error))
    }
  }, [showCtrader])

  useEffect(() => {
    if (open) {
      setTokenDraft(getAlorRefreshToken() ?? '')
      setOiTokenDraft(getOiServiceToken() ?? '')
      setCassandraEmail(loadCassandraEmail())
      setCassandraPassword(loadCassandraPassword())
      setCassandraLoggedIn(hasCassandraSession())
      setCassandraTradeAccount(loadCassandraTradeAccountNumber())
      setCassandraMessage(null)
      setMtAccounts(loadMetatraderAccounts())
      setMtBroker(
        (Object.keys(METATRADER_BROKER_PRESETS) as MetatraderBroker[]).find(
          (b) => !listMetatraderStoredBrokers().includes(b),
        ) ?? 'alfaforex',
      )
      setMtLogin('')
      setMtPassword('')
      setMtMessage(null)
      setVantageBroker(loadVantageBroker())
      setVantageEmail(loadVantageEmail())
      setVantagePassword(loadVantagePassword())
      setVantageLoggedIn(hasVantageSession())
      setVantageMessage(null)
      if (showMetatrader && hasMetatraderCredentials()) {
        void ensureMetatraderSession()
          .then((ok) => {
            setMtAccounts(loadMetatraderAccounts())
            const n = loadMetatraderAccounts().length
            setMtMessage(
              ok
                ? `MT5: восстановлено сессий · ${n}`
                : 'Не удалось войти в MetaTrader',
            )
          })
          .catch((error) => {
            setMtMessage(error instanceof Error ? error.message : String(error))
          })
      }
      if (showVantage && (hasVantageCredentials() || hasVantageSession())) {
        const emailHint = loadVantageEmail()
        void ensureVantageSession()
          .then((ok) => {
            setVantageLoggedIn(ok)
            setVantageMessage(
              ok
                ? `${emailHint || 'Vantage'} · сессия восстановлена`
                : 'Сессия не восстановлена — нажмите «Войти»',
            )
          })
          .catch((error) => {
            setVantageLoggedIn(false)
            setVantageMessage(error instanceof Error ? error.message : String(error))
          })
      }
      if (hasCassandraSession()) {
        void ensureCassandraSession()
          .then((ok) => {
            if (!ok) {
              throw new Error('Не удалось восстановить сессию Cassandra')
            }
            return fetchCassandraAccount()
          })
          .then((account) => {
            const numbers = [
              ...new Set(
                (account.tradeAccountAndBoardPairs ?? [])
                  .map((p) => String(p.tradeAccountNumber ?? '').trim())
                  .filter(Boolean),
              ),
            ]
            setCassandraAccounts(numbers)
            setCassandraLoggedIn(true)
            setCassandraMessage(
              `${account.fullName || account.email} · capex ${account.capexAccountNumber}`,
            )
          })
          .catch((error) => {
            setCassandraMessage(error instanceof Error ? error.message : String(error))
          })
      }
      void refreshCtraderStatus()
    }
  }, [open, refreshCtraderStatus, showMetatrader, showVantage])

  const handleVantageLogin = async () => {
    setVantageBusy(true)
    setVantageMessage('Открывается окно Client Portal…')
    try {
      const status = await loginVantage(vantageBroker, vantageEmail, vantagePassword)
      setVantageLoggedIn(Boolean(status.loggedIn))
      setVantageMessage(
        status.loggedIn
          ? `Вход: ${status.broker ?? vantageBroker} · ${status.symbols ?? 0} символов`
          : status.error ?? 'Ошибка входа',
      )
    } catch (error) {
      setVantageLoggedIn(false)
      setVantageMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setVantageBusy(false)
    }
  }

  const handleVantageLogout = async () => {
    setVantageBusy(true)
    try {
      await logoutVantage()
      setVantageLoggedIn(false)
      setVantagePassword('')
      setVantageMessage('Вышли из Vantage')
    } catch (error) {
      setVantageMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setVantageBusy(false)
    }
  }

  const mtFormBroker: MetatraderBroker =
    mtAvailableBrokers.includes(mtBroker) && mtAvailableBrokers.length > 0
      ? mtBroker
      : (mtAvailableBrokers[0] ?? 'alfaforex')

  const handleMetatraderLogin = async () => {
    setMtBusy(true)
    setMtMessage(null)
    try {
      const status = await loginMetatrader(mtFormBroker, mtLogin, mtPassword)
      setMtAccounts(loadMetatraderAccounts())
      const sess = status.sessions.find((s) => s.broker === mtFormBroker)
      setMtMessage(
        status.loggedIn
          ? `Вход: ${METATRADER_BROKER_PRESETS[mtFormBroker].label} · ${sess?.symbols ?? status.symbols ?? 0} символов`
          : status.error ?? 'Ошибка входа',
      )
      setMtLogin('')
      setMtPassword('')
      const nextFree = (Object.keys(METATRADER_BROKER_PRESETS) as MetatraderBroker[]).find(
        (b) => !listMetatraderStoredBrokers().includes(b),
      )
      if (nextFree) {
        setMtBroker(nextFree)
      }
    } catch (error) {
      setMtMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setMtBusy(false)
    }
  }

  const handleMetatraderLogout = async (broker: MetatraderBroker) => {
    setMtBusy(true)
    try {
      await logoutMetatrader(broker)
      const left = loadMetatraderAccounts()
      setMtAccounts(left)
      setMtMessage(`Выход: ${METATRADER_BROKER_PRESETS[broker].label}`)
      setMtBroker(broker)
    } catch (error) {
      setMtMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setMtBusy(false)
    }
  }

  // Пока настройки открыты — статус cTrader обновляется сам.
  useEffect(() => {
    if (!open || !showCtrader) {
      return
    }
    const timer = window.setInterval(() => {
      void refreshCtraderStatus()
    }, 2500)
    return () => window.clearInterval(timer)
  }, [open, showCtrader, refreshCtraderStatus])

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

  const handleCtraderLogin = async () => {
    setCtraderBusy(true)
    setCtraderMessage('Открой браузер и выдай доступ приложению…')
    try {
      await startCtraderOauthLogin()
      const status = await getCtraderAuthStatus()
      setCtraderStatus(status)
      setCtraderMessage(
        status.ready
          ? `Готово, account ${status.accountId ?? '—'}`
          : status.error ?? 'Сессия сохранена, подключение ещё не готово',
      )
    } catch (error) {
      setCtraderMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setCtraderBusy(false)
    }
  }

  const handleCtraderLogout = async () => {
    setCtraderBusy(true)
    setCtraderMessage(null)
    try {
      const status = await startCtraderOauthLogout()
      setCtraderStatus(status)
      setCtraderMessage('Выход выполнен')
    } catch (error) {
      setCtraderMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setCtraderBusy(false)
    }
  }

  const handleCassandraLogin = async () => {
    setCassandraBusy(true)
    setCassandraMessage(null)
    try {
      await loginCassandra(cassandraEmail, cassandraPassword)
      const account = await fetchCassandraAccount()
      const numbers = [
        ...new Set(
          (account.tradeAccountAndBoardPairs ?? [])
            .map((p) => String(p.tradeAccountNumber ?? '').trim())
            .filter(Boolean),
        ),
      ]
      setCassandraAccounts(numbers)
      setCassandraTradeAccount(loadCassandraTradeAccountNumber())
      setCassandraLoggedIn(true)
      setCassandraMessage(`Вход: ${account.fullName || account.email}`)
      notifyCassandraSettingsChanged()
    } catch (error) {
      setCassandraLoggedIn(false)
      setCassandraMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setCassandraBusy(false)
    }
  }

  const handleCassandraLogout = () => {
    clearCassandraSession()
    setCassandraPassword('')
    setCassandraLoggedIn(false)
    setCassandraAccounts([])
    setCassandraTradeAccount('')
    setCassandraMessage('Выход выполнен')
    notifyCassandraSettingsChanged()
  }

  const ctraderLoggedIn = Boolean(ctraderStatus?.loggedIn || ctraderStatus?.ready)

  const ctraderLabel = (() => {
    if (!ctraderStatus) {
      return 'статус неизвестен'
    }
    if (ctraderStatus.ready) {
      return `подключено · account ${ctraderStatus.accountId ?? '—'}`
    }
    if (ctraderStatus.loggedIn) {
      return ctraderStatus.error
        ? `сессия есть · ${ctraderStatus.error}`
        : 'сессия есть · подключение…'
    }
    if (ctraderStatus.error) {
      return ctraderStatus.error
    }
    return 'нет активной сессии'
  })()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="shrink-0">
          <DialogTitle>Настройки</DialogTitle>
          <DialogDescription>Токен Alor для загрузки свечей на графике.</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex min-h-0 flex-col gap-3">
          {onOpenDiagnostics ? (
            <div className="flex flex-col gap-2 rounded-md border border-[rgba(166,189,213,0.2)] bg-[rgba(255,255,255,0.02)] px-3 py-3">
              <div className="text-sm font-medium text-foreground">Подключения и хабы</div>
              <p className="text-xs text-muted-foreground">
                Статус FXPRO, BybitFX и локальных сервисов Tauri, включая доступ WebView к localhost.
              </p>
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    onOpenChange(false)
                    onOpenDiagnostics()
                  }}
                >
                  Открыть диагностику
                </Button>
              </div>
            </div>
          ) : null}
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
          {showCassandra ? (
            <div className="flex flex-col gap-2 rounded-md border border-[rgba(166,189,213,0.2)] bg-[rgba(255,255,255,0.02)] px-3 py-3">
              <div className="text-sm font-medium text-foreground">Cassandra (Prop)</div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="settings-cassandra-email">Email</Label>
                <Input
                  id="settings-cassandra-email"
                  type="email"
                  autoComplete="username"
                  value={cassandraEmail}
                  onChange={(event) => setCassandraEmail(event.target.value)}
                  disabled={cassandraBusy}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="settings-cassandra-password">Пароль</Label>
                <Input
                  id="settings-cassandra-password"
                  type="password"
                  autoComplete="current-password"
                  value={cassandraPassword}
                  onChange={(event) => setCassandraPassword(event.target.value)}
                  disabled={cassandraBusy}
                />
              </div>
              {cassandraLoggedIn && cassandraAccounts.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="settings-cassandra-account">Торговый счёт</Label>
                  <select
                    id="settings-cassandra-account"
                    className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                    value={cassandraTradeAccount}
                    onChange={(event) => {
                      const value = event.target.value
                      setCassandraTradeAccount(value)
                      saveCassandraTradeAccountNumber(value)
                      notifyCassandraSettingsChanged()
                    }}
                  >
                    {cassandraAccounts.map((account) => (
                      <option key={account} value={account}>
                        {account}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              {cassandraMessage ? (
                <p className="text-xs text-muted-foreground">{cassandraMessage}</p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {cassandraLoggedIn ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={cassandraBusy}
                    onClick={handleCassandraLogout}
                  >
                    Выйти
                  </Button>
                ) : (
                  <Button
                    type="button"
                    disabled={cassandraBusy || !cassandraEmail.trim() || !cassandraPassword}
                    onClick={() => void handleCassandraLogin()}
                  >
                    {cassandraBusy ? 'Вхожу…' : 'Войти'}
                  </Button>
                )}
              </div>
            </div>
          ) : null}
          {showMetatrader ? (
            <div className="flex flex-col gap-2 rounded-md border border-[rgba(166,189,213,0.2)] bg-[rgba(255,255,255,0.02)] px-3 py-3">
              <div className="text-sm font-medium text-foreground">MetaTrader 5</div>
              {mtAccounts.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {mtAccounts.map((account) => (
                    <div
                      key={account.broker}
                      className="flex items-center justify-between gap-2 rounded border border-[rgba(166,189,213,0.15)] px-2 py-1.5"
                    >
                      <div className="min-w-0 text-xs">
                        <div className="truncate font-medium text-foreground">
                          {METATRADER_BROKER_PRESETS[account.broker].label}
                        </div>
                        <div className="text-muted-foreground">счёт {account.login}</div>
                      </div>
                      <Button
                        type="button"
                        size="md"
                        variant="secondary"
                        disabled={mtBusy}
                        onClick={() => void handleMetatraderLogout(account.broker)}
                      >
                        Выйти
                      </Button>
                    </div>
                  ))}
                </div>
              ) : null}
              {mtAvailableBrokers.length > 0 ? (
                <>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="settings-mt-broker">Добавить брокера</Label>
                    <Select
                      value={mtFormBroker}
                      disabled={mtBusy}
                      onValueChange={(value) => setMtBroker(value as MetatraderBroker)}
                    >
                      <SelectTrigger id="settings-mt-broker" className="w-full">
                        <SelectValue placeholder="Выберите брокера" />
                      </SelectTrigger>
                      <SelectContent>
                        {mtAvailableBrokers.map((broker) => (
                          <SelectItem key={broker} value={broker}>
                            {METATRADER_BROKER_PRESETS[broker].label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="settings-mt-login">Логин (номер счёта)</Label>
                    <Input
                      id="settings-mt-login"
                      type="text"
                      inputMode="numeric"
                      autoComplete="username"
                      value={mtLogin}
                      onChange={(event) => setMtLogin(event.target.value)}
                      disabled={mtBusy}
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="settings-mt-password">Пароль</Label>
                    <Input
                      id="settings-mt-password"
                      type="password"
                      autoComplete="current-password"
                      value={mtPassword}
                      onChange={(event) => setMtPassword(event.target.value)}
                      disabled={mtBusy}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      disabled={mtBusy || !mtLogin.trim() || !mtPassword}
                      onClick={() => void handleMetatraderLogin()}
                    >
                      {mtBusy ? 'Вхожу…' : 'Добавить'}
                    </Button>
                  </div>
                </>
              ) : (
                <p className="text-xs text-muted-foreground">Все пресеты брокеров уже подключены.</p>
              )}
              {mtMessage ? <p className="text-xs text-muted-foreground">{mtMessage}</p> : null}
              <p className="text-xs text-muted-foreground">
                Можно держать несколько брокеров сразу (Alfa / BCS / Gerchik). Достаточно
                инвесторского пароля.
              </p>
            </div>
          ) : null}
          {showVantage ? (
            <div className="flex flex-col gap-2 rounded-md border border-[rgba(166,189,213,0.2)] bg-[rgba(255,255,255,0.02)] px-3 py-3">
              <div className="text-sm font-medium text-foreground">Vantage Web</div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="settings-vantage-broker">Брокер</Label>
                <Select
                  value={vantageBroker}
                  disabled={vantageBusy || vantageLoggedIn}
                  onValueChange={(value) => setVantageBroker(value as VantageBroker)}
                >
                  <SelectTrigger id="settings-vantage-broker" className="w-full">
                    <SelectValue placeholder="Выберите брокера" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="apac">Vantage APAC</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="settings-vantage-email">Email</Label>
                <Input
                  id="settings-vantage-email"
                  type="email"
                  autoComplete="username"
                  value={vantageEmail}
                  onChange={(event) => setVantageEmail(event.target.value)}
                  disabled={vantageBusy || vantageLoggedIn}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="settings-vantage-password">Пароль</Label>
                <Input
                  id="settings-vantage-password"
                  type="password"
                  autoComplete="current-password"
                  value={vantagePassword}
                  onChange={(event) => setVantagePassword(event.target.value)}
                  disabled={vantageBusy || vantageLoggedIn}
                />
              </div>
              {vantageMessage ? (
                <p className="text-xs text-muted-foreground">{vantageMessage}</p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {vantageLoggedIn ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={vantageBusy}
                    onClick={() => void handleVantageLogout()}
                  >
                    {vantageBusy ? 'Выхожу…' : 'Выйти'}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    disabled={vantageBusy || !vantageEmail.trim() || !vantagePassword}
                    onClick={() => void handleVantageLogin()}
                  >
                    {vantageBusy ? 'Вхожу…' : 'Войти'}
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Client Portal email/password. Хост Web Trade задаётся пресетом брокера.
              </p>
            </div>
          ) : null}
          {showCtrader ? (
            <div className="flex flex-col gap-2 rounded-md border border-[rgba(166,189,213,0.2)] bg-[rgba(255,255,255,0.02)] px-3 py-3">
              <div className="text-sm font-medium text-foreground">cTrader / FXPRO</div>
              <p className="text-xs text-muted-foreground">{ctraderLabel}</p>
              {ctraderMessage ? (
                <p className="text-xs text-muted-foreground">{ctraderMessage}</p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {ctraderLoggedIn ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={ctraderBusy}
                    onClick={() => void handleCtraderLogout()}
                  >
                    {ctraderBusy ? 'Выхожу…' : 'Выйти'}
                  </Button>
                ) : (
                  <Button type="button" disabled={ctraderBusy} onClick={() => void handleCtraderLogin()}>
                    {ctraderBusy ? 'Жду браузер…' : 'Войти через cTrader'}
                  </Button>
                )}
              </div>
              {!ctraderLoggedIn ? (
                <p className="text-xs text-muted-foreground">
                  Откроется системный браузер. В Open API portal должен быть redirect{' '}
                  <code className="text-[11px]">http://127.0.0.1:18765/callback</code>.
                </p>
              ) : null}
            </div>
          ) : null}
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
