import { SvelteMap } from 'svelte/reactivity';

import type { PanelStatus } from '#lib/plugins/api';

export const STATUS_MAX = 40;

/** The status each panel shows on its header, keyed by panel id. */
export const panelBadges = new SvelteMap<string, PanelStatus>();

/** Cuts long text and ignores a blank text or an unknown level, which clear the status. */
export function setPanelBadge(id: string, s: PanelStatus | null | undefined) {
  const text = typeof s?.text === 'string' ? s.text.trim().slice(0, STATUS_MAX) : '';
  if (!s || !text || (s.level !== 'info' && s.level !== 'warn')) return panelBadges.delete(id);
  panelBadges.set(id, { text, level: s.level });
}

export const clearPanelBadge = (id: string) => panelBadges.delete(id);
