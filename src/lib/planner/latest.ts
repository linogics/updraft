/** Runs requests of one kind so that only the newest one may write its result, an older answer or error is dropped. */
export function latest() {
  let current = 0;

  return {
    async run<T>(task: () => Promise<T>, ok: (value: T) => void, fail: (error: unknown) => void): Promise<void> {
      const mine = ++current;

      try {
        const value = await task();
        if (mine === current) ok(value);
      } catch (e) {
        if (mine === current) fail(e);
      }
    }
  };
}
