import type { Dock } from '#lib/studio/panels';

export type PanelGroup<T> = { key: Dock | 'hidden'; items: T[] };

/** Splits panels into the dock they sit in, and a last group for hidden ones. Empty groups are dropped. */
export function groupPanels<T extends { id: string }>(
  panels: T[],
  docks: Record<Dock, string[]>,
  hidden: string[]
): PanelGroup<T>[] {
  const where = (id: string): PanelGroup<T>['key'] =>
    hidden.includes(id)
      ? 'hidden'
      : ((['left', 'right', 'bottom'] as const).find((d) => docks[d].includes(id)) ?? 'hidden');

  return (['left', 'right', 'bottom', 'hidden'] as const)
    .map((key) => ({ key, items: panels.filter((p) => where(p.id) === key) }))
    .filter((g) => g.items.length);
}
