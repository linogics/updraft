import { untrack } from 'svelte';

/**
 * Undo history of one page. `track` runs in an effect and watches `read`. Changes that follow each other
 * within `settleMs` count as one step, so a drag is a single undo. `apply` puts a snapshot back.
 */
export class History<T> {
  private undos = $state.raw<T[]>([]);
  private redos = $state.raw<T[]>([]);
  private last: T | undefined;
  private lastJson = '';
  private lastAt = 0;
  private limit: number;
  private settleMs: number;

  canUndo = $derived(this.undos.length > 0);
  canRedo = $derived(this.redos.length > 0);

  constructor(
    private read: () => T,
    private apply: (v: T) => void,
    opts: { limit?: number; settleMs?: number } = {}
  ) {
    this.limit = opts.limit ?? 100;
    this.settleMs = opts.settleMs ?? 400;
  }

  /** Call inside an `$effect`, it re-runs whenever the state that `read` touches changes. */
  track() {
    const cur = this.read();
    const json = JSON.stringify(cur);
    untrack(() => {
      if (this.last === undefined) this.set(cur, json);
      else if (json !== this.lastJson) {
        const now = Date.now();
        if (now - this.lastAt > this.settleMs) {
          this.undos = [...this.undos, this.last].slice(-this.limit);
          this.redos = [];
        }

        this.lastAt = now;
        this.set(cur, json);
      }
    });
  }

  undo() {
    const prev = this.undos.at(-1);
    if (prev === undefined || this.last === undefined) return;
    this.redos = [...this.redos, this.last];
    this.undos = this.undos.slice(0, -1);
    this.restore(prev);
  }

  redo() {
    const next = this.redos.at(-1);
    if (next === undefined || this.last === undefined) return;
    this.undos = [...this.undos, this.last];
    this.redos = this.redos.slice(0, -1);
    this.restore(next);
  }

  /** Forgets all steps and takes the current state as the start. */
  reset() {
    this.undos = [];
    this.redos = [];
    this.lastAt = 0;
    const cur = this.read();
    this.set(cur, JSON.stringify(cur));
  }

  private restore(v: T) {
    this.apply(structuredClone(v));
    // Snapshot after apply, so a value that apply clamps does not count as a new change.
    const cur = this.read();
    this.set(cur, JSON.stringify(cur));
    this.lastAt = 0;
  }

  private set(v: T, json: string) {
    this.last = v;
    this.lastJson = json;
  }
}

/** What the buttons need, so a History of any snapshot type fits. */
export type HistoryControls = Pick<History<never>, 'undo' | 'redo' | 'canUndo' | 'canRedo'>;

/** Fields that keep their own undo. Buttons, checkboxes, sliders and colour pickers do not. */
export function hasOwnUndo(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;

  return t instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'color', 'button'].includes(t.type);
}

/** Runs undo or redo for Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z and Ctrl+Y. Returns true when it handled the key. */
export function historyKey(e: KeyboardEvent, h: HistoryControls): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || hasOwnUndo(e.target)) return false;
  const key = e.key.toLowerCase();
  if (key === 'z' && !e.shiftKey) h.undo();
  else if ((key === 'z' && e.shiftKey) || key === 'y') h.redo();
  else return false;
  e.preventDefault();

  return true;
}

export function isMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };

  return /mac/i.test(nav.userAgentData?.platform ?? nav.platform);
}

/** Shortcut text for a tooltip, like "Ctrl+Z" or "⌘Z". */
export function historyShortcut(redo: boolean): string {
  if (isMac()) return redo ? '⇧⌘Z' : '⌘Z';

  return redo ? 'Ctrl+Shift+Z' : 'Ctrl+Z';
}
