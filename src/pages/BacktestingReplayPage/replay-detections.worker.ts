// @ts-nocheck
import '../BacktestingPage/backtesting-worker-polyfill';

import { detectReplayDetectionsProgressive } from './replay-detections';
import type {
  ReplayDetectionsWorkerRequest,
  ReplayDetectionsWorkerResponse,
} from './replay-detections-worker-protocol';

/** Активные AbortController по id задачи. */
const activeJobs = new Map<string, AbortController>();

/**
 * Web Worker: детекции реплея вне main thread.
 */
self.onmessage = (event: MessageEvent<ReplayDetectionsWorkerRequest>) => {
  const message = event.data;
  if (message == null || typeof message !== 'object') return;

  if (message.type === 'cancel') {
    const ac = activeJobs.get(message.id);
    if (ac) {
      ac.abort();
      activeJobs.delete(message.id);
    }
    return;
  }

  if (message.type !== 'run' || typeof message.id !== 'string') {
    return;
  }

  const prev = activeJobs.get(message.id);
  if (prev) prev.abort();
  const ac = new AbortController();
  activeJobs.set(message.id, ac);

  void (async () => {
    try {
      const result = await detectReplayDetectionsProgressive(message.events, message.settings, {
        signal: ac.signal,
        onPartial: (partial, phase) => {
          if (ac.signal.aborted) return;
          const response: ReplayDetectionsWorkerResponse = {
            type: 'partial',
            id: message.id,
            result: partial,
            phase,
          };
          self.postMessage(response);
        },
      });
      if (ac.signal.aborted) return;
      const response: ReplayDetectionsWorkerResponse = {
        type: 'result',
        id: message.id,
        result,
      };
      self.postMessage(response);
    } catch (error) {
      if (ac.signal.aborted) return;
      if (error instanceof DOMException && error.name === 'AbortError') return;
      const response: ReplayDetectionsWorkerResponse = {
        type: 'error',
        id: message.id,
        message: error instanceof Error ? error.message : String(error),
      };
      self.postMessage(response);
    } finally {
      if (activeJobs.get(message.id) === ac) {
        activeJobs.delete(message.id);
      }
    }
  })();
};
