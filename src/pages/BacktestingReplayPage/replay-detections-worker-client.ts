// @ts-nocheck
import type { MoexDetectionTickerSettings } from '../ScalpingMoex/moex-detection-settings';
import type { ReplayTimelineEvent } from './replay-api';
import {
  detectReplayDetectionsProgressive,
  type ReplayDetectionsComputePhase,
  type ReplayDetectionsResult,
} from './replay-detections';
import type {
  ReplayDetectionsWorkerRequest,
  ReplayDetectionsWorkerResponse,
} from './replay-detections-worker-protocol';

interface PendingJob {
  /** Id */
  id: string;
  /** resolve */
  resolve: (result: ReplayDetectionsResult) => void;
  /** reject */
  reject: (error: Error) => void;
  /** partial */
  onPartial?: (
    partial: ReplayDetectionsResult,
    phase: ReplayDetectionsComputePhase,
  ) => void;
}

/**
 * Один Worker для детекций реплея — не фризит UI на полном дне.
 */
class ReplayDetectionsWorkerClient {
  private _worker: Worker | null = null;
  private _pending: PendingJob | null = null;
  private _nextId = 1;
  private _useWorker = typeof Worker !== 'undefined';
  private _initTried = false;

  /**
   * Прогон детекций (worker или progressive на main).
   */
  async run(
    events: readonly ReplayTimelineEvent[],
    settings: MoexDetectionTickerSettings,
    opts?: {
      /** Отмена */
      signal?: AbortSignal;
      /** Промежуточный результат + фаза */
      onPartial?: (
        partial: ReplayDetectionsResult,
        phase: ReplayDetectionsComputePhase,
      ) => void;
    },
  ): Promise<ReplayDetectionsResult> {
    if (opts?.signal?.aborted) {
      throw new DOMException('AbortError', 'AbortError');
    }

    if (!this._useWorker) {
      return detectReplayDetectionsProgressive(events, settings, opts);
    }

    try {
      this.ensureWorker();
      if (!this._useWorker || !this._worker) {
        return detectReplayDetectionsProgressive(events, settings, opts);
      }
      return await this.runOnWorker(events, settings, opts);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      // Worker упал / postMessage — fallback на main.
      return detectReplayDetectionsProgressive(events, settings, opts);
    }
  }

  /** Останавливает worker. */
  terminate(): void {
    this.cancelPending(new Error('Replay detections worker terminated'));
    if (this._worker) {
      this._worker.terminate();
      this._worker = null;
    }
    this._useWorker = false;
  }

  private ensureWorker(): void {
    if (this._initTried) return;
    this._initTried = true;
    try {
      const worker = new Worker(new URL('./replay-detections.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (event: MessageEvent<ReplayDetectionsWorkerResponse>) => {
        this.handleMessage(event.data);
      };
      worker.onerror = () => {
        this.cancelPending(new Error('Replay detections worker error'));
        this._useWorker = false;
        worker.terminate();
        this._worker = null;
      };
      this._worker = worker;
    } catch {
      this._useWorker = false;
      this._worker = null;
    }
  }

  private runOnWorker(
    events: readonly ReplayTimelineEvent[],
    settings: MoexDetectionTickerSettings,
    opts?: {
      signal?: AbortSignal;
      onPartial?: (
        partial: ReplayDetectionsResult,
        phase: ReplayDetectionsComputePhase,
      ) => void;
    },
  ): Promise<ReplayDetectionsResult> {
    const worker = this._worker;
    if (!worker) {
      return Promise.reject(new Error('Replay detections worker unavailable'));
    }

    // Новая задача отменяет предыдущую.
    if (this._pending) {
      this.postCancel(this._pending.id);
      this._pending.reject(new DOMException('AbortError', 'AbortError'));
      this._pending = null;
    }

    const id = `rd-${this._nextId++}`;
    const eventsCopy = [...events];

    return new Promise<ReplayDetectionsResult>((resolve, reject) => {
      const onAbort = () => {
        this.postCancel(id);
        if (this._pending?.id === id) {
          this._pending = null;
        }
        reject(new DOMException('AbortError', 'AbortError'));
      };

      if (opts?.signal) {
        if (opts.signal.aborted) {
          reject(new DOMException('AbortError', 'AbortError'));
          return;
        }
        opts.signal.addEventListener('abort', onAbort, { once: true });
      }

      this._pending = {
        id,
        onPartial: opts?.onPartial,
        resolve: (result) => {
          opts?.signal?.removeEventListener('abort', onAbort);
          resolve(result);
        },
        reject: (error) => {
          opts?.signal?.removeEventListener('abort', onAbort);
          reject(error);
        },
      };

      const request: ReplayDetectionsWorkerRequest = {
        type: 'run',
        id,
        events: eventsCopy,
        settings,
      };
      try {
        worker.postMessage(request);
      } catch (error) {
        this._pending = null;
        opts?.signal?.removeEventListener('abort', onAbort);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private handleMessage(response: ReplayDetectionsWorkerResponse): void {
    if (response == null) return;
    const pending = this._pending;
    if (!pending || pending.id !== response.id) return;

    if (response.type === 'partial') {
      pending.onPartial?.(response.result, response.phase);
      return;
    }

    this._pending = null;
    if (response.type === 'result') {
      pending.resolve(response.result);
      return;
    }
    pending.reject(new Error(response.message || 'Replay detections worker failed'));
  }

  private postCancel(id: string): void {
    if (!this._worker) return;
    const request: ReplayDetectionsWorkerRequest = { type: 'cancel', id };
    try {
      this._worker.postMessage(request);
    } catch {
      // ignore
    }
  }

  private cancelPending(error: Error): void {
    if (!this._pending) return;
    const pending = this._pending;
    this._pending = null;
    this.postCancel(pending.id);
    pending.reject(error);
  }
}

const replayDetectionsWorkerClient = new ReplayDetectionsWorkerClient();

/**
 * Детекции реплея в Web Worker (fallback — progressive на main).
 */
export async function detectReplayDetectionsInWorker(
  events: readonly ReplayTimelineEvent[],
  settings: MoexDetectionTickerSettings,
  opts?: {
    /** Отмена */
    signal?: AbortSignal;
    /** Промежуточный результат + фаза */
    onPartial?: (
      partial: ReplayDetectionsResult,
      phase: ReplayDetectionsComputePhase,
    ) => void;
  },
): Promise<ReplayDetectionsResult> {
  return replayDetectionsWorkerClient.run(events, settings, opts);
}
