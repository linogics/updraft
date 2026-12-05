/** Holds deletes back for a while so the user can undo them. The real delete runs when the delay ends. */
export function createPendingDeletes(run: (id: string) => void | Promise<void>, delayMs: number) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  function flush(id: string) {
    const t = timers.get(id);
    if (t === undefined) return;

    clearTimeout(t);
    timers.delete(id);
    void run(id);
  }

  return {
    has: (id: string) => timers.has(id),
    schedule(id: string) {
      timers.set(
        id,
        setTimeout(() => flush(id), delayMs)
      );
    },
    /** Returns false when the delete already ran. */
    undo(id: string) {
      const t = timers.get(id);
      if (t === undefined) return false;

      clearTimeout(t);
      timers.delete(id);
      return true;
    },
    flush,
    flushAll() {
      for (const id of [...timers.keys()]) flush(id);
    }
  };
}
