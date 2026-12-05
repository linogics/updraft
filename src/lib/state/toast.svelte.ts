const SHOW_MS = 6000;

interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
  /** Called when the toast goes away without the action being used. */
  onclose?: () => void;
}

export const toasts = $state<Toast[]>([]);
let next = 0;

export function dismiss(id: number) {
  const i = toasts.findIndex((t) => t.id === id);
  if (i < 0) return;

  const [t] = toasts.splice(i, 1);
  t.onclose?.();
}

/** Runs the action of a toast and removes it. */
export function act(id: number) {
  const t = toasts.find((x) => x.id === id);
  if (!t) return;

  t.onclose = undefined;
  t.action?.run();
  dismiss(id);
}

/** Shows a short message that goes away by itself. An action adds a button, `ms` changes how long it stays. */
export function toast(text: string, opts: Pick<Toast, 'action' | 'onclose'> & { ms?: number } = {}) {
  const id = next++;
  toasts.push({ id, text, action: opts.action, onclose: opts.onclose });
  setTimeout(() => dismiss(id), opts.ms ?? SHOW_MS);
}
