// @ts-nocheck
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

/** Query-параметр выбранного тикера на TWAP-страницах. */
export const TWAP_SYMBOL_QUERY_KEY = 'symbol';

export interface UseTwapSelectedSymbolOptions {
  /** Ключ localStorage для fallback и зеркалирования */
  storageKey: string;
  /** Символ по умолчанию, если нет ни в URL, ни в storage */
  defaultSymbol?: string;
  /** Нормализация (по умолчанию trim + upper) */
  normalize?: (raw: string) => string;
}

function defaultNormalize(raw: string): string {
  return raw.trim().toUpperCase();
}

function readStoredSymbol(storageKey: string, normalize: (raw: string) => string): string {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? normalize(raw) : '';
  } catch {
    return '';
  }
}

function writeStoredSymbol(storageKey: string, symbol: string): void {
  try {
    if (symbol) {
      localStorage.setItem(storageKey, symbol);
      return;
    }
    localStorage.removeItem(storageKey);
  } catch {
    // ignore
  }
}

/**
 * Выбранный тикер: приоритет `?symbol=`, затем localStorage, затем default.
 * При выборе обновляет query (replace) и localStorage.
 */
export function useTwapSelectedSymbol(
  options: UseTwapSelectedSymbolOptions,
): [string, (symbol: string) => void] {
  const { storageKey, defaultSymbol = '', normalize: normalizeOption } = options;
  const normalize = normalizeOption ?? defaultNormalize;
  const normalizeRef = useRef(normalize);
  normalizeRef.current = normalize;

  const [searchParams, setSearchParams] = useSearchParams();
  const symbolFromUrl = searchParams.get(TWAP_SYMBOL_QUERY_KEY);

  const [selectedSymbol, setSelectedSymbolState] = useState(() => {
    const fromUrl = normalize(symbolFromUrl ?? '');
    if (fromUrl) return fromUrl;
    const fromStorage = readStoredSymbol(storageKey, normalize);
    if (fromStorage) return fromStorage;
    return defaultSymbol ? normalize(defaultSymbol) : '';
  });

  /** URL → state при внешней смене query (назад/вперёд, прямая ссылка). */
  useEffect(() => {
    const fromUrl = normalizeRef.current(symbolFromUrl ?? '');
    if (!fromUrl) return;
    setSelectedSymbolState((prev) => (prev === fromUrl ? prev : fromUrl));
    writeStoredSymbol(storageKey, fromUrl);
  }, [storageKey, symbolFromUrl]);

  /** Если тикер есть в state, а в URL нет / другой — синхронизировать query. */
  useEffect(() => {
    if (!selectedSymbol) return;
    const current = normalizeRef.current(symbolFromUrl ?? '');
    if (current === selectedSymbol) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set(TWAP_SYMBOL_QUERY_KEY, selectedSymbol);
        return next;
      },
      { replace: true },
    );
  }, [selectedSymbol, setSearchParams, symbolFromUrl]);

  const setSelectedSymbol = useCallback(
    (symbol: string) => {
      const nextSymbol = normalizeRef.current(symbol);
      setSelectedSymbolState(nextSymbol);
      writeStoredSymbol(storageKey, nextSymbol);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (nextSymbol) {
            next.set(TWAP_SYMBOL_QUERY_KEY, nextSymbol);
          } else {
            next.delete(TWAP_SYMBOL_QUERY_KEY);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams, storageKey],
  );

  return [selectedSymbol, setSelectedSymbol];
}
