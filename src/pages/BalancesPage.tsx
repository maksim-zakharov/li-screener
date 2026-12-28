import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import {
  ensureCassandraSession,
  fetchCassandraAccount,
  hasCassandraSession,
  type CassandraAccountData,
} from '@/api/cassandra.api'
import { getCtraderAuthStatus, isCtraderAuthAvailable } from '@/api/ctrader-auth'
import { fetchCtraderSummary, type CtraderSummary } from '@/api/ctrader-fxpro'
import {
  ensureMetatraderSession,
  fetchMetatraderAccounts,
  hasMetatraderCredentials,
  hasMetatraderSession,
  METATRADER_BROKER_PRESETS,
  normalizeMetatraderBroker,
  type MetatraderAccount,
  type MetatraderBroker,
} from '@/api/metatrader.api'
import {
  ensureVantageSession,
  fetchVantageAccount,
  hasVantageCredentials,
  hasVantageSession,
  type VantageAccount,
} from '@/api/vantage.api'
import { isTauriShell } from '@/tauri/is-tauri-shell'
import {
  cassandraFinRezBoardLabel,
  mapCassandraFinRezToBalanceCards,
} from '@/trade/cassandra-trade/cassandra-finrez.signalr'
import {
  useCassandraFinRez,
  useCassandraFinRezConnected,
  useCassandraFinRezSync,
} from '@/trade/cassandra-trade/useCassandraPositionsSync'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@max89701/react-bybit-uikit/card'

function formatMoney(value: number, digits = 2): string {
  if (!Number.isFinite(value)) {
    return '—'
  }
  return value.toLocaleString('ru-RU', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

function metatraderBrokerLabel(broker: string | undefined): string {
  if (!broker) return 'MetaTrader'
  const key = normalizeMetatraderBroker(broker) as MetatraderBroker
  return METATRADER_BROKER_PRESETS[key]?.label ?? broker
}

/**
 * Страница балансов (Tauri): FXPRO + Cassandra + Vantage + MetaTrader; крипта — заглушка.
 */
export function BalancesPage() {
  if (!isTauriShell()) {
    return <Navigate to="/" replace />
  }
  return <BalancesPageInner />
}

function BalancesPageInner() {
  useCassandraFinRezSync()
  /** Все секции FinRez — без фильтра и без склейки. */
  const finRezRows = useCassandraFinRez(false)
  const finRezConnected = useCassandraFinRezConnected()
  const cassandraCards = useMemo(
    () => mapCassandraFinRezToBalanceCards(finRezRows),
    [finRezRows],
  )

  const [fxpro, setFxpro] = useState<CtraderSummary | null>(null)
  const [fxproError, setFxproError] = useState<string | null>(null)
  const [fxproLoading, setFxproLoading] = useState(false)
  const [cassandraAccount, setCassandraAccount] = useState<CassandraAccountData | null>(null)
  const [cassandraError, setCassandraError] = useState<string | null>(null)

  const [vantage, setVantage] = useState<VantageAccount | null>(null)
  const [vantageError, setVantageError] = useState<string | null>(null)
  const [vantageLoading, setVantageLoading] = useState(false)

  const [mt5Accounts, setMt5Accounts] = useState<MetatraderAccount[]>([])
  const [mt5Error, setMt5Error] = useState<string | null>(null)
  const [mt5Loading, setMt5Loading] = useState(false)

  const refreshFxpro = useCallback(async () => {
    if (!isCtraderAuthAvailable()) {
      setFxpro(null)
      setFxproError('cTrader доступен только в Tauri')
      return
    }
    setFxproLoading(true)
    setFxproError(null)
    try {
      const status = await getCtraderAuthStatus()
      if (!status.ready && !status.loggedIn) {
        setFxpro(null)
        setFxproError('Войдите в cTrader / FXPRO в Настройках')
        return
      }
      const summary = await fetchCtraderSummary()
      setFxpro(summary)
      if (!summary) {
        setFxproError(status.error || 'Нет данных summary')
      }
    } catch (error) {
      setFxpro(null)
      setFxproError(error instanceof Error ? error.message : String(error))
    } finally {
      setFxproLoading(false)
    }
  }, [])

  const refreshCassandraAccount = useCallback(async () => {
    if (!hasCassandraSession()) {
      setCassandraAccount(null)
      setCassandraError('Войдите в Cassandra в Настройках')
      return
    }
    setCassandraError(null)
    try {
      const restored = await ensureCassandraSession()
      if (!restored) {
        setCassandraAccount(null)
        setCassandraError('Не удалось восстановить сессию Cassandra')
        return
      }
      const account = await fetchCassandraAccount()
      setCassandraAccount(account)
    } catch (error) {
      setCassandraError(error instanceof Error ? error.message : String(error))
    }
  }, [])

  const refreshVantage = useCallback(async () => {
    if (!hasVantageSession() && !hasVantageCredentials()) {
      setVantage(null)
      setVantageError('Войдите в Vantage в Настройках')
      return
    }
    setVantageLoading(true)
    setVantageError(null)
    try {
      // Всегда ensure hub (не путать с фильтром Vantage в арбитражах).
      const ok = await ensureVantageSession()
      if (!ok) {
        setVantage(null)
        setVantageError('Войдите в Vantage в Настройках')
        return
      }
      const account = await fetchVantageAccount()
      setVantage(account)
      if (!account) {
        setVantageError('Нет данных счёта Vantage')
      }
    } catch (error) {
      setVantage(null)
      setVantageError(error instanceof Error ? error.message : String(error))
    } finally {
      setVantageLoading(false)
    }
  }, [])

  const refreshMt5 = useCallback(async () => {
    if (!hasMetatraderSession() && !hasMetatraderCredentials()) {
      setMt5Accounts([])
      setMt5Error('Войдите в MetaTrader в Настройках')
      return
    }
    setMt5Loading(true)
    setMt5Error(null)
    try {
      const ok = await ensureMetatraderSession()
      if (!ok) {
        setMt5Accounts([])
        setMt5Error('Войдите в MetaTrader в Настройках')
        return
      }
      const accounts = await fetchMetatraderAccounts()
      setMt5Accounts(accounts)
      if (accounts.length === 0) {
        setMt5Error('Нет данных счёта MetaTrader')
      }
    } catch (error) {
      setMt5Accounts([])
      setMt5Error(error instanceof Error ? error.message : String(error))
    } finally {
      setMt5Loading(false)
    }
  }, [])

  useEffect(() => {
    void refreshFxpro()
    void refreshCassandraAccount()
    void refreshVantage()
    void refreshMt5()
    const timer = window.setInterval(() => {
      void refreshFxpro()
      void refreshVantage()
      void refreshMt5()
    }, 15_000)
    return () => window.clearInterval(timer)
  }, [refreshFxpro, refreshCassandraAccount, refreshVantage, refreshMt5])

  const cassandraOwner =
    cassandraAccount?.fullName || cassandraAccount?.email || (hasCassandraSession() ? 'сессия есть' : null)

  const vantageBalance = vantage?.equity ?? vantage?.balance ?? null

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-semibold text-foreground">Балансы</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          FXPRO, Cassandra, Vantage и MetaTrader. Крипта — в разработке.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">FXPRO</CardTitle>
            <CardDescription>
              {fxproLoading ? 'Обновляю…' : fxpro ? `account ${fxpro.accountId}` : 'нет сессии'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {fxproError ? (
              <p className="text-sm text-muted-foreground">{fxproError}</p>
            ) : null}
            {fxpro ? (
              <div className="text-2xl font-semibold tabular-nums text-foreground">
                {formatMoney(fxpro.balance)}
              </div>
            ) : !fxproError ? (
              <p className="text-sm text-muted-foreground">Нет данных</p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Vantage</CardTitle>
            <CardDescription>
              {vantageLoading
                ? 'Обновляю…'
                : vantage?.accountId
                  ? `account ${vantage.accountId}`
                  : 'нет сессии'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {vantageError ? (
              <p className="text-sm text-muted-foreground">{vantageError}</p>
            ) : null}
            {vantageBalance != null ? (
              <div className="space-y-1">
                <div className="text-2xl font-semibold tabular-nums text-foreground">
                  {formatMoney(vantageBalance)}
                </div>
                {vantage?.balance != null && vantage?.equity != null && vantage.balance !== vantage.equity ? (
                  <p className="text-xs text-muted-foreground">
                    Balance {formatMoney(vantage.balance)} · Equity {formatMoney(vantage.equity)}
                  </p>
                ) : null}
              </div>
            ) : !vantageError ? (
              <p className="text-sm text-muted-foreground">Нет данных</p>
            ) : null}
          </CardContent>
        </Card>

        {mt5Error && mt5Accounts.length === 0 ? (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">MetaTrader</CardTitle>
              <CardDescription>{mt5Loading ? 'Обновляю…' : 'нет сессии'}</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">{mt5Error}</p>
            </CardContent>
          </Card>
        ) : null}

        {mt5Accounts.map((mt5) => (
          <Card key={`${mt5.broker}-${mt5.login}`}>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{metatraderBrokerLabel(mt5.broker)}</CardTitle>
              <CardDescription>
                {mt5Loading
                  ? 'Обновляю…'
                  : mt5.login
                    ? `login ${mt5.login}${mt5.currency ? ` · ${mt5.currency}` : ''}`
                    : 'нет сессии'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="space-y-1">
                <div className="text-2xl font-semibold tabular-nums text-foreground">
                  {formatMoney(mt5.equity || mt5.balance)}
                  {mt5.currency ? ` ${mt5.currency}` : ''}
                </div>
                {mt5.balance !== mt5.equity ? (
                  <p className="text-xs text-muted-foreground">
                    Balance {formatMoney(mt5.balance)} · Equity {formatMoney(mt5.equity)}
                  </p>
                ) : null}
              </div>
            </CardContent>
          </Card>
        ))}

        {cassandraError ? (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Cassandra</CardTitle>
              <CardDescription>
                {hasCassandraSession() ? 'сессия есть' : 'нет сессии'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">{cassandraError}</p>
            </CardContent>
          </Card>
        ) : null}

        {hasCassandraSession() && cassandraCards.length === 0 ? (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Cassandra</CardTitle>
              <CardDescription>
                {cassandraOwner
                  ? `${cassandraOwner} · FinRez ${finRezConnected ? 'live' : '…'}`
                  : 'сессия есть'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                {finRezConnected ? 'Жду FinRez…' : 'Подключаю FinRez hub…'}
              </p>
            </CardContent>
          </Card>
        ) : null}

        {cassandraCards.map((card) => (
          <Card key={card.key}>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{card.title}</CardTitle>
              <CardDescription>
                Cassandra · {card.accountLabel} · {cassandraFinRezBoardLabel(card.board)}
                {finRezConnected ? ' · live' : ''}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <div className="text-muted-foreground">Всего</div>
                  <div className="font-semibold tabular-nums">
                    {formatMoney(card.total)} {card.unit}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Доступно</div>
                  <div className="font-semibold tabular-nums">
                    {formatMoney(card.available)} {card.unit}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Финрез</div>
                  <div className="font-semibold tabular-nums">{formatMoney(card.finrez)}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Просадка</div>
                  <div className="font-semibold tabular-nums">{formatMoney(card.drawdown)}</div>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}

        <Card className="md:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Крипта</CardTitle>
            <CardDescription>Bybit / CEX</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">В разработке</p>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
