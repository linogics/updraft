import type { SyncStatus } from '#lib/sync/engine.svelte';

export type RailSyncKind = 'local' | 'syncing' | 'offline' | 'error' | 'waiting' | 'synced';

export interface RailSync {
  kind: RailSyncKind;
  /** Relative time for the long text, only when synced. */
  ago?: string;
  /** Narrow relative time for the collapsed rail, only when synced. */
  short?: string;
}

/** What the rail's sync line shows. Signed out means the files only live on this device. */
export function railSync(i: {
  signedIn: boolean;
  status?: SyncStatus;
  lastSyncAt: number | null;
  now: number;
  locale: string;
}): RailSync {
  if (!i.signedIn) return { kind: 'local' };
  if (i.status && i.status !== 'idle') return { kind: i.status };
  if (i.lastSyncAt == null) return { kind: 'waiting' };

  const s = Math.max(0, (i.now - i.lastSyncAt) / 1000);
  const [value, unit] =
    s < 45
      ? [0, 'second']
      : s < 3600
        ? [Math.round(s / 60), 'minute']
        : s < 86_400
          ? [Math.round(s / 3600), 'hour']
          : [Math.round(s / 86_400), 'day'];
  const ago = new Intl.RelativeTimeFormat(i.locale, { numeric: 'auto', style: 'short' }).format(
    -value,
    unit as Intl.RelativeTimeFormatUnit
  );
  const short = value
    ? new Intl.NumberFormat(i.locale, { style: 'unit', unit, unitDisplay: 'narrow' }).format(value)
    : ago;

  return { kind: 'synced', ago, short };
}
