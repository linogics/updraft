const SHOW_MS = 6000;

export const toasts = $state<{ id: number; text: string }[]>([]);
let next = 0;

export function dismiss(id: number) {
  const i = toasts.findIndex((t) => t.id === id);
  if (i >= 0) toasts.splice(i, 1);
}

/** Shows a short message that goes away by itself. */
export function toast(text: string) {
  const id = next++;
  toasts.push({ id, text });
  setTimeout(() => dismiss(id), SHOW_MS);
}
