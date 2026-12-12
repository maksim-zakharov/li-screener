// @ts-nocheck
import type { BacktestRunParams } from './backtesting-engine';
import { packBacktestAlignedBars } from './backtesting-aligned-bars-pack';
import { slimBacktestResult } from './backtesting-result-slim';
import type { BacktestLoadProgress, BacktestLoadedData, BacktestResult } from './backtesting-types';
import type {
  BacktestEngineWorkerResult,
  BacktestWorkerRequest,
  BacktestWorkerResponse,
} from './backtesting-worker-protocol';

/** Один worker: UI не фризит, без N копий object-graph через structured clone */
function resolvePoolSize(): number {
  return 1;
}

/** Прогресс бектеста из Worker */
export type BacktestWorkerProgressCallback = (progress: BacktestLoadProgress) => void;

interface PendingJob {
  /** resolve */
  resolve: (result: BacktestEngineWorkerResult) => void;
  /** reject */
  reject: (error: Error) => void;
  /** Прогресс (не завершает job) */
  onProgress?: BacktestWorkerProgressCallback;
}

/**
 * Пул Web Worker для runBacktest: всегда вне main thread.
 * Бары уходят Transferable Float64Array — без OOM от clone длинных рядов.
 */
class BacktestingWorkerPool {
  private readonly _workers: Worker[] = [];
  private readonly _idle: Worker[] = [];
  private readonly _pending = new Map<string, PendingJob>();
  private readonly _waiters: Array<(worker: Worker) => void> = [];
  private _nextId = 1;
  private _useWorkers = typeof Worker !== 'undefined';
  private _initTried = false;

  /** Запускает движок в Worker, затем ужимает data для UI */
  async run(
    data: BacktestLoadedData,
    params: BacktestRunParams,
    onProgress?: BacktestWorkerProgressCallback,
  ): Promise<BacktestResult> {
    if (typeof Worker === 'undefined' || !this._useWorkers) {
      throw new Error('Web Worker недоступен: бектест выполняется только в Worker');
    }

    this.ensureWorkers();
    if (!this._useWorkers || this._workers.length === 0) {
      throw new Error('Не удалось создать Web Worker для бектеста');
    }

    const legSymbols = params.legs.map((leg) => leg.symbol);
    const packedBars = packBacktestAlignedBars(data.alignedBars, legSymbols);
    const engineResult = await this.runOnWorker(
      {
        packedBars,
        legFundingHistories: data.legFundingHistories,
        ...(data.legInitialMargins != null ? { legInitialMargins: data.legInitialMargins } : {}),
        ...(data.legVolumes != null ? { legVolumes: data.legVolumes } : {}),
      },
      params,
      onProgress,
    );

    const result: BacktestResult = {
      ...engineResult,
      data,
    };

    // Снимаем legCloses in-place — иначе React state держит тяжёлые объекты
    return slimBacktestResult(result);
  }

  /** Останавливает пул */
  terminate(): void {
    this.terminateAll();
    this._useWorkers = false;
  }

  private ensureWorkers(): void {
    if (this._initTried) {
      return;
    }
    this._initTried = true;

    const size = resolvePoolSize();
    for (let index = 0; index < size; index += 1) {
      try {
        const worker = new Worker(new URL('./backtesting.worker.ts', import.meta.url), {
          type: 'module',
        });
        worker.onmessage = (event: MessageEvent<BacktestWorkerResponse>) => {
          this.handleWorkerMessage(worker, event.data);
        };
        worker.onerror = () => {
          this.failAllPending(new Error('Ошибка Backtesting Worker'));
          this._useWorkers = false;
          this.terminateAll();
        };
        this._workers.push(worker);
        this._idle.push(worker);
      } catch {
        this._useWorkers = false;
        this.terminateAll();
        return;
      }
    }
  }

  private async runOnWorker(
    data: BacktestWorkerRequest['data'],
    params: BacktestRunParams,
    onProgress?: BacktestWorkerProgressCallback,
  ): Promise<BacktestEngineWorkerResult> {
    const worker = await this.acquireWorker();
    const id = `bt-${this._nextId++}`;

    return new Promise<BacktestEngineWorkerResult>((resolve, reject) => {
      this._pending.set(id, { resolve, reject, onProgress });
      const request: BacktestWorkerRequest = {
        type: 'run',
        id,
        data,
        params,
      };
      try {
        // Transfer buffer: на main values станет detached, исходные alignedBars остаются
        worker.postMessage(request, [data.packedBars.values.buffer]);
      } catch (error) {
        this._pending.delete(id);
        this.releaseWorker(worker);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private handleWorkerMessage(worker: Worker, response: BacktestWorkerResponse): void {
    if (response == null) {
      this.releaseWorker(worker);
      return;
    }

    if (response.type === 'progress') {
      const pending = this._pending.get(response.id);
      pending?.onProgress?.({
        current: response.current,
        total: response.total,
        label: response.label,
        percent: response.percent,
      });
      return;
    }

    if (response.type !== 'result' && response.type !== 'error') {
      this.releaseWorker(worker);
      return;
    }

    const pending = this._pending.get(response.id);
    this._pending.delete(response.id);
    this.releaseWorker(worker);

    if (pending == null) {
      return;
    }

    if (response.type === 'result') {
      pending.resolve(response.result);
      return;
    }
    pending.reject(new Error(response.message || 'Backtesting worker failed'));
  }

  private acquireWorker(): Promise<Worker> {
    const idle = this._idle.pop();
    if (idle != null) {
      return Promise.resolve(idle);
    }
    return new Promise((resolve) => {
      this._waiters.push(resolve);
    });
  }

  private releaseWorker(worker: Worker): void {
    const waiter = this._waiters.shift();
    if (waiter != null) {
      waiter(worker);
      return;
    }
    if (this._workers.includes(worker) && !this._idle.includes(worker)) {
      this._idle.push(worker);
    }
  }

  private failAllPending(error: Error): void {
    for (const pending of this._pending.values()) {
      pending.reject(error);
    }
    this._pending.clear();
    this._waiters.length = 0;
  }

  private terminateAll(): void {
    for (const worker of this._workers) {
      worker.terminate();
    }
    this._workers.length = 0;
    this._idle.length = 0;
    this._waiters.length = 0;
  }
}

const backtestingWorkerPool = new BacktestingWorkerPool();

/**
 * Запускает бектест только в Web Worker (без fallback на main thread).
 */
export async function runBacktestInWorker(
  data: BacktestLoadedData,
  params: BacktestRunParams,
  onProgress?: BacktestWorkerProgressCallback,
): Promise<BacktestResult> {
  return backtestingWorkerPool.run(data, params, onProgress);
}
