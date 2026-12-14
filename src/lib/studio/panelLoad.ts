import type { PanelDef } from './panels';

// One import per panel for the whole session, so moving a panel to another dock does not load it twice.
// Plain cache, nothing renders from it.
const loads = new Map<string, ReturnType<PanelDef['load']>>();

const key = (panel: PanelDef) => panel.key ?? panel.id;

export function loadPanel(panel: PanelDef) {
  let p = loads.get(key(panel));
  if (!p) {
    p = panel.load();
    loads.set(key(panel), p);
    // A failed import can be retried the next time the panel is shown.
    p.catch(() => loads.delete(key(panel)));
  }

  return p;
}
