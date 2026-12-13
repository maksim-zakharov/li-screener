import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import {
  ensureCassandraBases,
  fetchCassandraAccount,
  hasCassandraSession,
  type CassandraAccountData,
} from '@/api/cassandra.api'
import { getCtraderAuthStatus, isCtraderAuthAvailable } from '@/api/ctrader-auth'
import { fetchCtraderSummary, type CtraderSummary } from '@/api/ctrader-fxpro'
import { isTauriShell } from '@/tauri/is-tauri-shell'
import { groupCassandraFinRezByAccount } from '@/trade/cassandra-trade/cassandra-finrez.signalr'
import { normalizeCassandraAccountNumber } from '@/trade/cassandra-trade/cassandra-positions.signalr'
import {
  useCassandraFinRez,
  useCassandraFinRezConnected,
  useCassandraFinRezSync,
} from '@/trade/cassandra-trade/useCassandraPositionsSync'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

function formatMoney(value: number, digits = 2): string {
  if (!Number.isFinite(value)) {
    return '—'
  }
  return value.toLocaleString('ru-RU', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

/**
 * Страница балансов (Tauri): FXPRO + Cassandra; крипта — заглушка.
 */
export function BalancesPage() {
  if (!isTauriShell()) {
    return <Navigate to="/" replace />
  }
  return <BalancesPageInner />
}

function BalancesPageInner() {
  useCassandraFinRezSync()
  /** Все счета FinRez — без фильтра по выбранному в настройках. */
  const finRezRows = useCassandraFinRez(false)
  const finRezConnected = useCassandraFinRezConnected()
  const finRezCards = useMemo(() => groupCassandraFinRezByAccount(finRezRows), [finRezRows])

  const [fxpro, setFxpro] = useState<CtraderSummary | null>(null)
  const [fxproError, setFxproError] = useState<string | null>(null)
  const [fxproLoading, setFxproLoading] = useState(false)
  const [cassandraAccount, setCassandraAccount] = useState<CassandraAccountData | null>(null)
  const [cassandraError, setCassandraError] = useState<string | null>(null)

  const cassandraCards = useMemo(() => {
    const byAccount = new Map(finRezCards.map((card) => [card.account, card]))
    const order: string[] = []
    const seen = new Set<string>()

    for (const pair of cassandraAccount?.tradeAccountAndBoardPairs ?? []) {
      const account = normalizeCassandraAccountNumber(pair.tradeAccountNumber)
      if (!account || seen.has(account)) {
        continue
      }
      seen.add(account)
      order.push(account)
    }
    for (const card of finRezCards) {
      if (seen.has(card.account)) {
        continue
      }
      seen.add(card.account)
      order.push(card.account)
    }

    return order.map((account) => {
      const live = byAccount.get(account)
      if (live) {
        return live
      }
      const bare = account.replace(/^0+/, '') || account
      return {
        account,
        label: bare,
        available: 0,
        total: 0,
        finrez: 0,
        drawdown: 0,
        spot: null,
        futures: null,
      }
    })
  }, [cassandraAccount, finRezCards])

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
      await ensureCassandraBases()
      const account = await fetchCassandraAccount()
      setCassandraAccount(account)
    } catch (error) {
      setCassandraError(error instanceof Error ? error.message : String(error))
    }
  }, [])

  useEffect(() => {
    void refreshFxpro()
    void refreshCassandraAccount()
    const timer = window.setInterval(() => {
      void refreshFxpro()
    }, 15_000)
    return () => window.clearInterval(timer)
  }, [refreshFxpro, refreshCassandraAccount])

  const cassandraOwner =
    cassandraAccount?.fullName || cassandraAccount?.email || (hasCassandraSession() ? 'сессия есть' : null)

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-semibold text-foreground">Балансы</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          FXPRO (cTrader) и Cassandra. Крипта — в разработке.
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

        {cassandraError && !hasCassandraSession() ? (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Cassandra</CardTitle>
              <CardDescription>нет сессии</CardDescription>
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
          <Card key={card.account}>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Cassandra · {card.label}</CardTitle>
              <CardDescription>
                {cassandraOwner
                  ? `${cassandraOwner} · FinRez ${finRezConnected ? 'live' : '…'}`
                  : `счёт ${card.label}`}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <div className="text-muted-foreground">Всего</div>
                  <div className="font-semibold tabular-nums">{formatMoney(card.total)}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Доступно</div>
                  <div className="font-semibold tabular-nums">{formatMoney(card.available)}</div>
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
              {(card.spot || card.futures) && (
                <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                  <div>
                    Spot:{' '}
                    <span className="tabular-nums text-foreground">
                      {card.spot
                        ? `${formatMoney(card.spot.available)} ${card.spot.unit}`
                        : '—'}
                    </span>
                  </div>
                  <div>
                    Futures:{' '}
                    <span className="tabular-nums text-foreground">
                      {card.futures
                        ? `${formatMoney(card.futures.available)} ${card.futures.unit}`
                        : '—'}
                    </span>
                  </div>
                </div>
              )}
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
