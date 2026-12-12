// @ts-nocheck
/**
 * Склеивает частые notify внешних сторов: state уже обновлён,
 * слушатели (React) дергаются не чаще чем раз в delayMs.
 */
export function createStoreNotifyCoalescer(emit: () => void, delayMs: number) {
  let timer: number | null = null;
  let pending = false;

  const flush = () => {
    timer = null;
    if (!pending) return;
    pending = false;
    emit();
  };

  return {
    /** Отложить emit (или склеить с уже запланированным). */
    schedule(): void {
      pending = true;
      if (timer != null) return;
      timer = window.setTimeout(flush, delayMs);
    },
    /** Сразу отправить слушателям (сбрасывает таймер). */
    flushNow(): void {
      if (timer != null) {
        window.clearTimeout(timer);
        timer = null;
      }
      pending = false;
      emit();
    },
    /** Отменить отложенный emit (без вызова). */
    cancel(): void {
      if (timer != null) {
        window.clearTimeout(timer);
        timer = null;
      }
      pending = false;
    },
  };
}
