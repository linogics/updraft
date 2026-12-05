import { m } from '#lib/paraglide/messages';

export type ShortcutPage = 'studio' | 'plan' | 'logbook';
export interface Shortcut {
  keys: string;
  label: () => string;
}

/** Undo and redo text depends on the platform, so the caller passes it in. */
export function shortcutsFor(page: ShortcutPage, undo: string, redo: string): Shortcut[] {
  const history = [
    { keys: undo, label: m.help_key_undo },
    { keys: redo, label: m.help_key_redo }
  ];

  if (page === 'studio') {
    return [
      { keys: 'Space', label: m.help_key_play },
      { keys: '← →', label: m.help_key_seek },
      ...history,
      { keys: 'Ctrl+C, Ctrl+V', label: m.help_key_copy_paste },
      { keys: 'Delete', label: m.help_key_delete_timeline }
    ];
  }

  if (page === 'plan') return [...history, { keys: 'Delete', label: m.help_key_delete_point }];

  return [{ keys: 'Esc', label: m.help_key_close_filters }];
}

/** The page a route id belongs to. Everything outside the studio and the planner is a logbook page. */
export function shortcutPage(routeId: string | null): ShortcutPage {
  return routeId === '/studio' ? 'studio' : routeId === '/plan' ? 'plan' : 'logbook';
}
