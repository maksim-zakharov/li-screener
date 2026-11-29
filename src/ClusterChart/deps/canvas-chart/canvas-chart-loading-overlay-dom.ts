import { createSpinnerElement } from '@/components/ui/spinner-dom';

export interface CreateCanvasChartLoadingOverlayElOptions {
  /** Подпись под спиннером; пустая строка — только спиннер */
  label?: string;
  /** Скрыть сразу после создания */
  hidden?: boolean;
  /** Полупрозрачный фон поверх графика (по умолчанию да) */
  dimmed?: boolean;
}

/**
 * DOM-версия {@link CanvasChartLoadingOverlay} для imperative-контроллеров (screener canvas).
 */
export function createCanvasChartLoadingOverlayEl(
  options: CreateCanvasChartLoadingOverlayElOptions = {},
): HTMLDivElement {
  const label = options.label ?? '';
  const dimmed = options.dimmed !== false;
  const el = document.createElement('div');
  el.style.cssText = [
    'position:absolute',
    'inset:0',
    'display:flex',
    'flex-direction:column',
    'align-items:center',
    'justify-content:center',
    'gap:8px',
    'pointer-events:none',
    'z-index:1',
    dimmed ? 'background:rgba(16,16,20,0.5)' : 'background:transparent',
  ].join(';');
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  if (label) el.setAttribute('aria-label', label);
  else el.setAttribute('aria-label', 'Loading');

  el.appendChild(createSpinnerElement('size-7 text-muted-foreground'));

  if (label) {
    const text = document.createElement('span');
    text.style.cssText = 'font-size:11px;color:rgb(139,139,142)';
    text.textContent = label;
    el.appendChild(text);
  }

  if (options.hidden) {
    el.style.display = 'none';
  }
  return el;
}
