// @ts-nocheck
import { lastValueFrom } from 'rxjs';
import type { HistoryObject } from 'alor-api';
import dayjs from 'dayjs';

import type { ResolutionString } from '@/assets/charting_library';
import type { DataService } from '@/api/common/data.service';
import { normalizeChartHistoryPayload } from '@/api/common/chart-history-merge';
import { unwrapCryptoProxyResponseBody } from '@/api/common/unwrap-crypto-proxy-response';
import { lookupMoexFortsSecurity } from '@/api/utils/moex-forts-securities-catalog';
import { parseBacktestingMoexCancellationDateTime } from '@/pages/BacktestingPage/backtesting-quarter-range';
import { fetchJson } from '@/query/fetch-json';
import { isElectronShell } from '@/utils';

import type { BacktestingTest3Candle } from './backtesting-test3-atrp';

const CBR_KEY_RATE_PATH = '/DailyInfoWebServ/DailyInfo.asmx';
const CBR_KEY_RATE_DIRECT_URL = `https://www.cbr.ru${CBR_KEY_RATE_PATH}`;
const CBR_KEY_RATE_VITE_URL = `/cbr-api${CBR_KEY_RATE_PATH}`;
const CBR_KEY_RATE_LS_KEY = 'backtesting-test3-cbr-key-rate';

/**
 * Загружает свечи через DataService и нормализует в BacktestingTest3Candle[].
 */
export async function fetchBacktestingTest3Candles(
  dataService: DataService,
  ticker: string,
  resolution: string,
  fromSec: number,
  toSec: number,
): Promise<BacktestingTest3Candle[]> {
  if (toSec <= fromSec) {
    return [];
  }
  const tfSec =
    resolution === 'D' || resolution === '1D' ? 86400 : resolution === '60' ? 3600 : Number.parseInt(resolution, 10) * 60 || 900;
  const countBack = Math.ceil((toSec - fromSec) / tfSec) + 32;
  const result = await lastValueFrom(
    dataService.getChartData(ticker, resolution as ResolutionString, {
      from: fromSec,
      to: toSec,
      firstDataRequest: true,
      countBack,
    }),
  );
  return normalizeChartHistoryPayload(result)
    .map((c: HistoryObject) => {
      const tNum = Number(c.time);
      const timeSec = !Number.isFinite(tNum) ? 0 : tNum > 1e12 ? Math.floor(tNum / 1000) : Math.floor(tNum);
      return {
        time: timeSec,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      };
    })
    .filter((c) => c.time >= fromSec && c.time <= toSec)
    .filter((c) => c.high > 0 && c.low > 0 && c.close > 0)
    .sort((a, b) => a.time - b.time);
}

/**
 * Парсит ключевую ставку (%) из SOAP KeyRateXML.
 */
export function parseCbrKeyRatePercentFromSoapXml(xml: string): number | null {
  const innerMatch = xml.match(/<KeyRateXMLResult>([\s\S]*?)<\/KeyRateXMLResult>/i);
  const source = innerMatch?.[1] ?? xml;
  const rateRegex = /<Rate>(\d{1,2}[.,]\d{1,2})<\/Rate>/gi;
  const firstMatch = rateRegex.exec(source);
  if (!firstMatch) {
    return null;
  }
  const ratePercent = Number.parseFloat(firstMatch[1].replace(',', '.'));
  return Number.isFinite(ratePercent) && ratePercent > 0 ? ratePercent : null;
}

function buildCbrKeyRateSoapEnvelope(): string {
  const now = dayjs();
  const fromDate = now.subtract(1, 'year').toDate().toISOString();
  const toDate = now.toDate().toISOString();
  return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <KeyRateXML xmlns="http://web.cbr.ru/">
      <fromDate>${fromDate}</fromDate>
      <ToDate>${toDate}</ToDate>
    </KeyRateXML>
  </soap:Body>
</soap:Envelope>`;
}

async function postCbrKeyRateSoap(url: string): Promise<string> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      SOAPAction: 'http://web.cbr.ru/KeyRateXML',
    },
    body: buildCbrKeyRateSoapEnvelope(),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.text();
}

/**
 * Ключевая ставка ЦБ как доля (0.16 = 16%).
 * Electron — напрямую на cbr.ru; Vite DEV — `/cbr-api`; prod-браузер — `/crypto/proxy`.
 */
export async function fetchCbrKeyRateAnnual(): Promise<number | null> {
  try {
    let xml: string;
    if (isElectronShell()) {
      xml = await postCbrKeyRateSoap(CBR_KEY_RATE_DIRECT_URL);
    } else if (import.meta.env.DEV) {
      xml = await postCbrKeyRateSoap(CBR_KEY_RATE_VITE_URL);
    } else {
      const payload = await fetchJson<unknown>({
        path: '/crypto/proxy',
        method: 'POST',
        body: {
          method: 'POST',
          url: CBR_KEY_RATE_DIRECT_URL,
          headers: {
            'Content-Type': 'text/xml; charset=utf-8',
            SOAPAction: 'http://web.cbr.ru/KeyRateXML',
          },
          body: buildCbrKeyRateSoapEnvelope(),
        },
      });
      const unwrapped = unwrapCryptoProxyResponseBody(payload);
      xml = typeof unwrapped === 'string' ? unwrapped : String(unwrapped ?? '');
    }
    const percent = parseCbrKeyRatePercentFromSoapXml(xml);
    if (percent == null) {
      throw new Error('Не удалось распарсить ставку ЦБ');
    }
    const annual = percent / 100;
    try {
      localStorage.setItem(CBR_KEY_RATE_LS_KEY, String(annual));
    } catch {
      // ignore
    }
    return annual;
  } catch {
    try {
      const cached = Number.parseFloat(localStorage.getItem(CBR_KEY_RATE_LS_KEY) ?? '');
      if (Number.isFinite(cached) && cached > 0) {
        return cached;
      }
    } catch {
      // ignore
    }
    return null;
  }
}

const CHINA_LPR_PATH = '/r/cms/www/chinamoney/data/currency/bk-lpr.json';
const CHINA_LPR_DIRECT_URL = `https://www.chinamoney.com.cn${CHINA_LPR_PATH}`;
const CHINA_LPR_VITE_URL = `/chinamoney-api${CHINA_LPR_PATH}`;
const CHINA_LPR_LS_KEY = 'chart-fair-china-lpr-1y';
/** Fallback LPR 1Y, если API/кэш недоступны (~3%). */
export const CHINA_LPR_FALLBACK_ANNUAL = 0.03;

/**
 * Парсит LPR 1Y (%) из JSON chinamoney bk-lpr.
 */
export function parseChinaLpr1YPercentFromJson(payload: unknown): number | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const records = (payload as { records?: unknown }).records;
  if (!Array.isArray(records)) {
    return null;
  }
  const oneY = records.find(
    (row) => row && typeof row === 'object' && String((row as { termCode?: unknown }).termCode).toUpperCase() === '1Y',
  ) as { shibor?: unknown } | undefined;
  const raw = oneY?.shibor ?? null;
  if (raw == null) {
    return null;
  }
  const percent = Number.parseFloat(String(raw).replace(',', '.'));
  return Number.isFinite(percent) && percent > 0 ? percent : null;
}

async function fetchChinaLprJson(url: string): Promise<unknown> {
  const res = await fetch(url, { method: 'GET' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

/**
 * LPR 1Y Китая как доля (0.03 = 3%).
 * Electron — напрямую; Vite DEV — `/chinamoney-api`; prod-браузер — `/crypto/proxy`.
 * При ошибке — localStorage, затем {@link CHINA_LPR_FALLBACK_ANNUAL}.
 */
export async function fetchChinaLprAnnual(): Promise<number> {
  try {
    let payload: unknown;
    if (isElectronShell()) {
      payload = await fetchChinaLprJson(CHINA_LPR_DIRECT_URL);
    } else if (import.meta.env.DEV) {
      payload = await fetchChinaLprJson(CHINA_LPR_VITE_URL);
    } else {
      const raw = await fetchJson<unknown>({
        path: '/crypto/proxy',
        method: 'POST',
        body: {
          method: 'GET',
          url: CHINA_LPR_DIRECT_URL,
        },
      });
      payload = unwrapCryptoProxyResponseBody(raw);
      if (typeof payload === 'string') {
        try {
          payload = JSON.parse(payload) as unknown;
        } catch {
          // оставляем строку — parse вернёт null
        }
      }
    }
    const percent = parseChinaLpr1YPercentFromJson(payload);
    if (percent == null) {
      throw new Error('Не удалось распарсить LPR Китая');
    }
    const annual = percent / 100;
    try {
      localStorage.setItem(CHINA_LPR_LS_KEY, String(annual));
    } catch {
      // ignore
    }
    return annual;
  } catch {
    try {
      const cached = Number.parseFloat(localStorage.getItem(CHINA_LPR_LS_KEY) ?? '');
      if (Number.isFinite(cached) && cached > 0) {
        return cached;
      }
    } catch {
      // ignore
    }
    return CHINA_LPR_FALLBACK_ANNUAL;
  }
}

/**
 * Unix-секунда экспирации квартальника (Alor cancellation) или null.
 */
export async function fetchBacktestingTest3ExpirySec(ticker: string): Promise<number | null> {
  const row = await lookupMoexFortsSecurity(ticker);
  const expiry = row?.cancellation ? parseBacktestingMoexCancellationDateTime(row.cancellation) : null;
  if (!expiry) {
    return null;
  }
  return expiry.unix();
}
