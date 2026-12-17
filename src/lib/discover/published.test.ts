import { describe, expect, it } from 'vitest';

import { readPublished, writePublished } from './published';

const store = (value: string | null) => ({ getItem: () => value });

describe('published scenes', () => {
  it('reads what was written', () => {
    let saved = '';
    writePublished([{ id: 'a', server: 's', title: 't' }], { setItem: (_k, v) => (saved = v) });
    expect(readPublished(store(saved))).toEqual([{ id: 'a', server: 's', title: 't' }]);
  });

  it('treats bad storage as empty and drops bad rows', () => {
    expect(readPublished(store(null))).toEqual([]);
    expect(readPublished(store('{'))).toEqual([]);
    expect(readPublished(store('{"a":1}'))).toEqual([]);
    expect(readPublished(store('[{"id":1},null,{"id":"a","server":"s","title":"t"}]'))).toHaveLength(1);
  });

  it('survives a storage that throws', () => {
    expect(() =>
      writePublished([], {
        setItem: () => {
          throw new Error('full');
        }
      })
    ).not.toThrow();
  });
});
