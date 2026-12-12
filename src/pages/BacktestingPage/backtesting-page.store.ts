// @ts-nocheck
import { create } from 'zustand';
import { devtools } from 'zustand/middleware';

import {
  DEFAULT_BACKTESTING_PAIR_TEMPLATE_ID,
  buildBacktestingPairFromTemplate,
  getBacktestingAllContractsQuartersNewestFirst,
  getBacktestingLegAmountKey,
  getBacktestingPairById,
  getBacktestingPairTemplateById,
  getBacktestingTemplateLegs,
  parseBacktestingPairSelection,
  type BacktestingRunMode,
} from './backtesting-config';
import type { BacktestLoadProgress, BacktestResult } from './backtesting-types';
import { loadBacktestingSettings, saveBacktestingSettings, type BacktestingSettings } from './backtesting-storage';

/** Фаза прогона бектеста */
export type BacktestPhase = 'idle' | 'loading' | 'running' | 'done' | 'error';

/** Вид верхней панели графика */
export type BacktestingTopChartView = 'spread' | 'performance' | 'equity' | `leg:${string}`;

/** Placeholder объёма ноги для пустого поля */
export function getBacktestingLegAmountPlaceholder(symbol: string): string {
  if (symbol === 'GLDRUBF' || symbol === 'GLDRUB_TOM' || symbol === 'SLVRUBF') {
    /** 31.1 г = 1 oz = 1 лот HL / FXPRO / XAUEUR_xp / XAGEUR_xp */
    return '31.1';
  }
  if (
    symbol.endsWith('_xp') ||
    symbol.startsWith('#') ||
    symbol.startsWith('HYPERLIQUID:') ||
    symbol === 'XAUUSD' ||
    symbol === 'FXPRO:XAUUSD' ||
    symbol === 'XAGUSD' ||
    symbol === 'XPTUSD' ||
    symbol === 'XPDUSD' ||
    symbol === 'FXPRO:USDCNH' ||
    symbol === 'BYBIT:BTCUSDT' ||
    symbol === 'BYBIT:ETHUSDT'
  ) {
    return '1';
  }
  const base = symbol.split('-')[0];
  if (
    base === 'GOLD' ||
    base === 'SILV' ||
    base === 'PLT' ||
    base === 'PLD' ||
    base === 'ED' ||
    base === 'ALIBABA' ||
    base === 'COCOA' ||
    base === 'BR' ||
    base === 'NG' ||
    base === 'BTC' ||
    base === 'ETH' ||
    symbol === 'BTCUSDF' ||
    symbol === 'ETHUSDF'
  ) {
    return '1';
  }
  return '100';
}

/** Начальные settings с placeholder-объёмами по ногам */
export function createInitialBacktestingSettings(): BacktestingSettings {
  const loaded = loadBacktestingSettings();
  const isAllContracts = loaded.runMode === 'all-contracts';
  const pair = isAllContracts
    ? getBacktestingTemplateLegs(
        getBacktestingPairTemplateById(loaded.pairId) ??
          getBacktestingPairTemplateById(DEFAULT_BACKTESTING_PAIR_TEMPLATE_ID)!,
      )
    : getBacktestingPairById(loaded.pairId).legs;
  const legAmounts: Record<string, string> = {};
  for (const leg of pair) {
    const amountKey = getBacktestingLegAmountKey(leg.symbol);
    const stored = loaded.legAmounts[amountKey] ?? loaded.legAmounts[leg.symbol] ?? '';
    legAmounts[amountKey] = stored.trim() ? stored : getBacktestingLegAmountPlaceholder(leg.symbol);
  }
  return { ...loaded, legAmounts };
}

interface BacktestingPageState {
  /** Диалог параметров открыт */
  settingsOpen: boolean;
  /** Идёт резолв периода квартала */
  quarterRangeLoading: boolean;
  /** Ошибка резолва экспирации */
  quarterRangeError: string | null;
  /** Подпись экспирации */
  quarterExpiryLabel: string | null;
  /** Unix начала дня экспирации */
  quarterExpiryUnixSec: number | null;
  /** Фаза прогона */
  phase: BacktestPhase;
  /** Прогресс загрузки/расчёта */
  loadProgress: BacktestLoadProgress | null;
  /** Результат последнего прогона */
  result: BacktestResult | null;
  /** Выбранная позиция на графике/в таблице */
  selectedPositionId: string | null;
  /** Вкладка верхнего графика */
  topChartView: BacktestingTopChartView;
  /** Фильтр ног PnL (пусто = все) */
  selectedPnlLegKeys: string[];
  /** Текст ошибки прогона */
  errorMessage: string | null;
  /** Настройки (persist localStorage) */
  settings: BacktestingSettings;
  /** Вкладка таблицы результатов */
  resultsTab: string;
  /** Вкладка заявок по символу */
  ordersTab: string;
  /** Id текущего прогона (отмена устаревших) */
  runId: number;

  setSettingsOpen: (open: boolean) => void;
  setQuarterRangeLoading: (loading: boolean) => void;
  setQuarterRangeError: (error: string | null) => void;
  setQuarterExpiryLabel: (label: string | null) => void;
  setQuarterExpiryUnixSec: (unixSec: number | null) => void;
  clearQuarterRange: () => void;
  setPhase: (phase: BacktestPhase) => void;
  setLoadProgress: (progress: BacktestLoadProgress | null) => void;
  setLoadProgressIfCurrent: (runId: number, progress: BacktestLoadProgress) => void;
  setResult: (result: BacktestResult | null) => void;
  setSelectedPositionId: (id: string | null) => void;
  toggleSelectedPositionId: (id: string) => void;
  setTopChartView: (view: BacktestingTopChartView) => void;
  setSelectedPnlLegKeys: (keys: string[] | ((prev: string[]) => string[])) => void;
  setErrorMessage: (message: string | null) => void;
  setSettings: (next: BacktestingSettings | ((prev: BacktestingSettings) => BacktestingSettings)) => void;
  patchSettings: (patch: Partial<BacktestingSettings>) => void;
  setLegAmount: (symbol: string, value: string) => void;
  setPairId: (pairId: string) => void;
  setRunMode: (runMode: BacktestingRunMode) => void;
  ensureLegAmountPlaceholders: (legSymbols: readonly { symbol: string }[]) => void;
  setResultsTab: (tab: string) => void;
  setOrdersTab: (tab: string) => void;
  /** Старт прогона: новый runId, сброс UI результата */
  beginRun: () => number;
  completeRun: (runId: number, result: BacktestResult) => void;
  failRun: (runId: number, message: string) => void;
}

function persistSettings(settings: BacktestingSettings): void {
  saveBacktestingSettings(settings);
}

/**
 * Внешний стор /backtesting-moex: настройки, прогон, UI вкладок.
 * Не держим это в React useState страницы — меньше лишних ререндеров оркестратора.
 */
export const useBacktestingPageStore = create<BacktestingPageState>()(
  devtools(
    (set, get) => ({
      settingsOpen: false,
      quarterRangeLoading: false,
      quarterRangeError: null,
      quarterExpiryLabel: null,
      quarterExpiryUnixSec: null,
      phase: 'idle',
      loadProgress: null,
      result: null,
      selectedPositionId: null,
      topChartView: 'spread',
      selectedPnlLegKeys: [],
      errorMessage: null,
      settings: typeof window !== 'undefined' ? createInitialBacktestingSettings() : loadBacktestingSettings(),
      resultsTab: 'positions',
      ordersTab: '',
      runId: 0,

      setSettingsOpen: (open) => set({ settingsOpen: open }, false, 'backtesting/setSettingsOpen'),
      setQuarterRangeLoading: (loading) => set({ quarterRangeLoading: loading }, false, 'backtesting/setQuarterRangeLoading'),
      setQuarterRangeError: (error) => set({ quarterRangeError: error }, false, 'backtesting/setQuarterRangeError'),
      setQuarterExpiryLabel: (label) => set({ quarterExpiryLabel: label }, false, 'backtesting/setQuarterExpiryLabel'),
      setQuarterExpiryUnixSec: (unixSec) => set({ quarterExpiryUnixSec: unixSec }, false, 'backtesting/setQuarterExpiryUnixSec'),
      clearQuarterRange: () =>
        set(
          {
            quarterRangeLoading: false,
            quarterRangeError: null,
            quarterExpiryLabel: null,
            quarterExpiryUnixSec: null,
          },
          false,
          'backtesting/clearQuarterRange',
        ),
      setPhase: (phase) => set({ phase }, false, 'backtesting/setPhase'),
      setLoadProgress: (progress) => set({ loadProgress: progress }, false, 'backtesting/setLoadProgress'),
      setLoadProgressIfCurrent: (runId, progress) => {
        if (get().runId !== runId) {
          return;
        }
        set({ loadProgress: progress }, false, 'backtesting/setLoadProgressIfCurrent');
      },
      setResult: (result) => set({ result }, false, 'backtesting/setResult'),
      setSelectedPositionId: (id) => set({ selectedPositionId: id }, false, 'backtesting/setSelectedPositionId'),
      toggleSelectedPositionId: (id) =>
        set(
          (state) => ({ selectedPositionId: state.selectedPositionId === id ? null : id }),
          false,
          'backtesting/toggleSelectedPositionId',
        ),
      setTopChartView: (view) => set({ topChartView: view }, false, 'backtesting/setTopChartView'),
      setSelectedPnlLegKeys: (keys) =>
        set(
          (state) => ({
            selectedPnlLegKeys: typeof keys === 'function' ? keys(state.selectedPnlLegKeys) : keys,
          }),
          false,
          'backtesting/setSelectedPnlLegKeys',
        ),
      setErrorMessage: (message) => set({ errorMessage: message }, false, 'backtesting/setErrorMessage'),
      setSettings: (next) =>
        set(
          (state) => {
            const settings = typeof next === 'function' ? next(state.settings) : next;
            persistSettings(settings);
            return { settings };
          },
          false,
          'backtesting/setSettings',
        ),
      patchSettings: (patch) =>
        set(
          (state) => {
            const settings = { ...state.settings, ...patch };
            persistSettings(settings);
            return { settings };
          },
          false,
          'backtesting/patchSettings',
        ),
      setLegAmount: (symbol, value) =>
        set(
          (state) => {
            const settings = {
              ...state.settings,
              legAmounts: {
                ...state.settings.legAmounts,
                [symbol]: value,
              },
            };
            persistSettings(settings);
            return { settings };
          },
          false,
          'backtesting/setLegAmount',
        ),
      setPairId: (pairId) =>
        set(
          (state) => {
            const prev = state.settings;
            if (prev.runMode === 'all-contracts') {
              const settings = { ...prev, pairId };
              persistSettings(settings);
              return { settings };
            }
            const nextPair = getBacktestingPairById(pairId);
            const nextLegAmounts: Record<string, string> = {};
            for (const leg of nextPair.legs) {
              const amountKey = getBacktestingLegAmountKey(leg.symbol);
              const stored = prev.legAmounts[amountKey] ?? prev.legAmounts[leg.symbol] ?? '';
              nextLegAmounts[amountKey] = stored.trim()
                ? stored
                : getBacktestingLegAmountPlaceholder(leg.symbol);
            }
            const settings = { ...prev, pairId, legAmounts: nextLegAmounts };
            persistSettings(settings);
            return { settings };
          },
          false,
          'backtesting/setPairId',
        ),
      setRunMode: (runMode) =>
        set(
          (state) => {
            const prev = state.settings;
            if (prev.runMode === runMode) {
              return state;
            }

            if (runMode === 'all-contracts') {
              const selection = parseBacktestingPairSelection(prev.pairId, 'contract');
              const templateId = selection.pairTemplateId ?? DEFAULT_BACKTESTING_PAIR_TEMPLATE_ID;
              const template =
                getBacktestingPairTemplateById(templateId) ??
                getBacktestingPairTemplateById(DEFAULT_BACKTESTING_PAIR_TEMPLATE_ID)!;
              const nextLegAmounts: Record<string, string> = {};
              for (const leg of getBacktestingTemplateLegs(template)) {
                nextLegAmounts[leg.symbol] = prev.legAmounts[leg.symbol] ?? '';
                for (const [key, value] of Object.entries(prev.legAmounts)) {
                  if (getBacktestingLegAmountKey(key) === leg.symbol) {
                    nextLegAmounts[leg.symbol] = value;
                  }
                }
              }
              const settings = {
                ...prev,
                runMode,
                pairId: templateId,
                legAmounts: nextLegAmounts,
                dateFrom: '',
                dateTo: '',
              };
              persistSettings(settings);
              return { settings };
            }

            const templateId = prev.pairId || DEFAULT_BACKTESTING_PAIR_TEMPLATE_ID;
            const newestQuarter = getBacktestingAllContractsQuartersNewestFirst(templateId)[0] ?? '6.26';
            const nextPair =
              buildBacktestingPairFromTemplate(templateId, newestQuarter) ??
              getBacktestingPairById(`${DEFAULT_BACKTESTING_PAIR_TEMPLATE_ID}-6-26`);
            const nextLegAmounts: Record<string, string> = {};
            for (const leg of nextPair.legs) {
              const amountKey = getBacktestingLegAmountKey(leg.symbol);
              nextLegAmounts[amountKey] = prev.legAmounts[amountKey] ?? prev.legAmounts[leg.symbol] ?? '';
            }
            const settings = {
              ...prev,
              runMode,
              pairId: nextPair.id,
              legAmounts: nextLegAmounts,
            };
            persistSettings(settings);
            return { settings };
          },
          false,
          'backtesting/setRunMode',
        ),
      ensureLegAmountPlaceholders: (legs) =>
        set(
          (state) => {
            let changed = false;
            const nextLegAmounts = { ...state.settings.legAmounts };
            for (const leg of legs) {
              const amountKey = getBacktestingLegAmountKey(leg.symbol);
              const raw = nextLegAmounts[amountKey] ?? nextLegAmounts[leg.symbol] ?? '';
              if (!raw.trim()) {
                nextLegAmounts[amountKey] = getBacktestingLegAmountPlaceholder(leg.symbol);
                changed = true;
              }
            }
            if (!changed) {
              return state;
            }
            const settings = { ...state.settings, legAmounts: nextLegAmounts };
            persistSettings(settings);
            return { settings };
          },
          false,
          'backtesting/ensureLegAmountPlaceholders',
        ),
      setResultsTab: (tab) => set({ resultsTab: tab }, false, 'backtesting/setResultsTab'),
      setOrdersTab: (tab) => set({ ordersTab: tab }, false, 'backtesting/setOrdersTab'),
      beginRun: () => {
        const runId = get().runId + 1;
        set(
          {
            runId,
            settingsOpen: false,
            phase: 'loading',
            loadProgress: null,
            result: null,
            selectedPositionId: null,
            topChartView: 'spread',
            errorMessage: null,
          },
          false,
          'backtesting/beginRun',
        );
        return runId;
      },
      completeRun: (runId, result) => {
        if (get().runId !== runId) {
          return;
        }
        set(
          {
            result,
            phase: 'done',
            loadProgress: null,
          },
          false,
          'backtesting/completeRun',
        );
      },
      failRun: (runId, message) => {
        if (get().runId !== runId) {
          return;
        }
        set(
          {
            errorMessage: message,
            phase: 'error',
            loadProgress: null,
          },
          false,
          'backtesting/failRun',
        );
      },
    }),
    { name: 'BacktestingPageStore' },
  ),
);
