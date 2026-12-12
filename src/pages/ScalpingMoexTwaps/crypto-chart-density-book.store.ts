// @ts-nocheck
import { sampleTime, Subject, type Subscription } from 'rxjs';

import type { DataService } from '@/api/common/data.service';
import {
  aggregateCryptoDensityBookLevels,
  flattenCryptoBookVenueLevels,
  type CryptoBookVenueContribution,
} from '@/components/crypto-chart-density-book';
import {
  isChartCryptoDensityBookActive,
  type ChartCryptoDensitySetting,
  type CryptoDensityVenue,
} from '@/components/TWChart/modules/chart-crypto-density-settings/chart-crypto-density-settings';
import {
  CHART_DENSITY_ORDERBOOK_DELAY_MS,
  fingerprintChartDensityHistogramLevels,
  type ChartDensityHistogramLevel,
} from '@/components/TWChart/modules/chart-density-overlays/chart-density-overlays';
import {
  subscribeCryptoDensityVenueOrderbook,
  type CryptoDensityOrderbookUsdtBook,
} from '@/components/crypto-density-orderbook-subscribe';

/** Цель live-стакана crypto density для ячейки графика. */
export interface CryptoChartDensityBookTarget {
  /** Тикер ячейки */
  cellTicker: string;
  /** Bare-символ для подписок */
  bareSymbol: string;
  /** Выбранные venues */
  venues: readonly CryptoDensityVenue[];
  /** Порог яркой плотности USDT */
  minNotionalUsdt: number;
  /** Формат подписи объёма */
  volumeFormat: 'exact' | 'compact';
}

/** Резолвер настроек crypto density. */
export type CryptoChartDensityBookSettingResolver = (cellTicker: string) => ChartCryptoDensitySetting;

/** Параметры сессии live-стакана. */
export interface CryptoChartDensityBookSessionParams {
  /** DataService */
  dataService: DataService;
  /** Цели */
  targets: readonly CryptoChartDensityBookTarget[];
  /** Актуальные настройки */
  getSetting: CryptoChartDensityBookSettingResolver;
}

/** Колбэк слушателя. */
export type CryptoChartDensityBookListener = () => void;

const EMPTY_LEVELS = new Map<string, ChartDensityHistogramLevel[]>();

interface CellVenueBooks {
  /** Последний снимок по venue */
  byVenue: Map<CryptoDensityVenue, CryptoDensityOrderbookUsdtBook>;
}

interface BookSession {
  /** Параметры */
  params: CryptoChartDensityBookSessionParams;
  /** Уровни по cellTicker */
  levelsByCell: Map<string, ChartDensityHistogramLevel[]>;
  /** Fingerprint по ячейке */
  fingerprintByCell: Map<string, string>;
  /** Книги по ячейке */
  booksByCell: Map<string, CellVenueBooks>;
  /** Отписки venue */
  unsubscribers: Array<() => void>;
  /** Rx throttle */
  subscriptions: Subscription[];
  /** Слушатели UI */
  listeners: Set<CryptoChartDensityBookListener>;
  /** Тики пересчёта (throttle) */
  tick$: Subject<string>;
}

/**
 * Внешний стор live-стакана crypto density (multi-venue → агрегат USDT).
 */
class CryptoChartDensityBookStore {
  private readonly _sessions = new Map<string, BookSession>();

  /**
   * Создаёт/обновляет сессию: переподписывает venues по targets.
   */
  upsertSession(sessionId: string, params: CryptoChartDensityBookSessionParams): void {
    const id = sessionId.trim();
    if (!id) return;

    const prev = this._sessions.get(id);
    if (prev) {
      this._tearDown(prev);
    }

    const tick$ = new Subject<string>();
    const session: BookSession = {
      params,
      levelsByCell: new Map(),
      fingerprintByCell: new Map(),
      booksByCell: new Map(),
      unsubscribers: [],
      subscriptions: [],
      listeners: prev?.listeners ?? new Set(),
      tick$,
    };
    this._sessions.set(id, session);

    if (!params.targets.length) {
      this._notify(session);
      return;
    }

    session.subscriptions.push(
      tick$.pipe(sampleTime(CHART_DENSITY_ORDERBOOK_DELAY_MS)).subscribe({
        next: (cellTicker) => {
          const current = this._sessions.get(id);
          if (!current) return;
          this._recomputeCell(current, cellTicker);
        },
      }),
    );

    const ds = params.dataService;
    for (const target of params.targets) {
      session.booksByCell.set(target.cellTicker, { byVenue: new Map() });
      for (const venue of target.venues) {
        const unsub = subscribeCryptoDensityVenueOrderbook(
          ds,
          venue,
          target.bareSymbol,
          (book) => {
            const current = this._sessions.get(id);
            if (!current) return;
            const cellBooks = current.booksByCell.get(target.cellTicker);
            if (!cellBooks) return;
            cellBooks.byVenue.set(venue, book);
            current.tick$.next(target.cellTicker);
          },
        );
        if (unsub) {
          session.unsubscribers.push(unsub);
        }
      }
    }
  }

  /** Удаляет сессию и отписки. */
  removeSession(sessionId: string): void {
    const id = sessionId.trim();
    const session = this._sessions.get(id);
    if (!session) return;
    this._tearDown(session);
    this._sessions.delete(id);
  }

  /** Уровни гистограммы сессии. */
  getLevels(sessionId: string): ReadonlyMap<string, ChartDensityHistogramLevel[]> {
    return this._sessions.get(sessionId.trim())?.levelsByCell ?? EMPTY_LEVELS;
  }

  /** Есть ли ненулевые уровни в сессии. */
  hasLevels(sessionId: string): boolean {
    const levels = this.getLevels(sessionId);
    for (const list of levels.values()) {
      if (list.length) return true;
    }
    return false;
  }

  /** Подписка на обновления. */
  subscribe(sessionId: string, listener: CryptoChartDensityBookListener): () => void {
    const session = this._sessions.get(sessionId.trim());
    if (!session) {
      return () => undefined;
    }
    session.listeners.add(listener);
    return () => {
      session.listeners.delete(listener);
    };
  }

  private _recomputeCell(session: BookSession, cellTicker: string): void {
    const setting = session.params.getSetting(cellTicker);
    if (!isChartCryptoDensityBookActive(setting)) {
      this._publishLevels(session, cellTicker, []);
      return;
    }

    const cellBooks = session.booksByCell.get(cellTicker);
    if (!cellBooks) {
      this._publishLevels(session, cellTicker, []);
      return;
    }

    const contributions: CryptoBookVenueContribution[] = [];
    const allowed = new Set(setting.bookVenues);
    for (const [venue, book] of cellBooks.byVenue) {
      if (!allowed.has(venue)) continue;
      contributions.push(...flattenCryptoBookVenueLevels(venue, book));
    }

    this._publishLevels(
      session,
      cellTicker,
      aggregateCryptoDensityBookLevels({
        contributions,
        minNotionalUsdt: setting.bookMinNotionalUsdt,
        volumeFormat: setting.volumeFormat,
      }),
    );
  }

  private _publishLevels(
    session: BookSession,
    cellTicker: string,
    nextLevels: ChartDensityHistogramLevel[],
  ): void {
    const nextFp = fingerprintChartDensityHistogramLevels(nextLevels);
    if (session.fingerprintByCell.get(cellTicker) === nextFp) {
      return;
    }
    session.fingerprintByCell.set(cellTicker, nextFp);
    session.levelsByCell = new Map(session.levelsByCell);
    session.levelsByCell.set(cellTicker, nextLevels);
    this._notify(session);
  }

  private _notify(session: BookSession): void {
    for (const listener of session.listeners) {
      try {
        listener();
      } catch (error) {
        console.error('Ошибка слушателя cryptoChartDensityBookStore', error);
      }
    }
  }

  private _tearDown(session: BookSession): void {
    for (const unsub of session.unsubscribers) {
      try {
        unsub();
      } catch {
        // ignore
      }
    }
    session.unsubscribers = [];
    for (const sub of session.subscriptions) {
      sub.unsubscribe();
    }
    session.subscriptions = [];
    try {
      session.tick$.complete();
    } catch {
      // ignore
    }
  }
}

/** Глобальный стор live-стакана crypto density. */
export const cryptoChartDensityBookStore = new CryptoChartDensityBookStore();
