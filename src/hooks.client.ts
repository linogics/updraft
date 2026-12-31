// Runs before any app module, so the stores that read their settings on import see the empty storage.
if (location.pathname.replace(/(\.html)?\/?$/, '') === '/render') isolateStorage();

/** The render page is unattended: it must not read or write what this browser keeps. */
function isolateStorage() {
  const items = new Map<string, string>();
  const memory: Storage = {
    get length() {
      return items.size;
    },
    key: (i) => [...items.keys()][i] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, String(value)),
    removeItem: (key) => void items.delete(key),
    clear: () => items.clear()
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: memory });
  Object.defineProperty(window, 'indexedDB', { configurable: true, value: undefined });
}
