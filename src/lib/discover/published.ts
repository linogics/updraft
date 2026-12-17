// The scenes this browser published, so the pilot can copy the link or unpublish later.
export interface PublishedScene {
  id: string;
  server: string;
  title: string;
}

const KEY = 'updraft:scenes';

/** Storage can throw or hold anything, so a bad value reads as an empty list. */
export function readPublished(storage: Pick<Storage, 'getItem'> = localStorage): PublishedScene[] {
  try {
    const raw: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];

    return raw.filter((s): s is PublishedScene => {
      const o = s as Partial<Record<keyof PublishedScene, unknown>> | null;
      return !!o && typeof o.id === 'string' && typeof o.server === 'string' && typeof o.title === 'string';
    });
  } catch {
    return [];
  }
}

export function writePublished(list: PublishedScene[], storage: Pick<Storage, 'setItem'> = localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Not remembered, the link still works.
  }
}
