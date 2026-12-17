import { describe, expect, it } from 'vitest';

import { latest } from './latest';

const deferred = <T>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));

  return { promise, resolve, reject };
};

describe('latest', () => {
  it('drops the answer of an outdated request', async () => {
    const gate = latest();
    const [a, b] = [deferred<string>(), deferred<string>()];
    const seen: string[] = [];
    const first = gate.run(
      () => a.promise,
      (v) => seen.push(v),
      () => seen.push('error')
    );
    const second = gate.run(
      () => b.promise,
      (v) => seen.push(v),
      () => seen.push('error')
    );
    b.resolve('new');
    a.resolve('old');
    await Promise.all([first, second]);
    expect(seen).toEqual(['new']);
  });

  it('drops a late error of an outdated request', async () => {
    const gate = latest();
    const [a, b] = [deferred<string>(), deferred<string>()];
    const seen: string[] = [];
    const first = gate.run(
      () => a.promise,
      (v) => seen.push(v),
      () => seen.push('error')
    );
    const second = gate.run(
      () => b.promise,
      (v) => seen.push(v),
      () => seen.push('error')
    );
    b.resolve('new');
    a.reject(new Error('late'));
    await Promise.all([first, second]);
    expect(seen).toEqual(['new']);
  });

  it('reports the error of the newest request', async () => {
    const seen: string[] = [];
    await latest().run(
      () => Promise.reject(new Error('x')),
      () => seen.push('ok'),
      (e) => seen.push((e as Error).message)
    );
    expect(seen).toEqual(['x']);
  });
});
