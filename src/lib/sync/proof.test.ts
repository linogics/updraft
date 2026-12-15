import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { solveProof } from './proof';

describe('solveProof', () => {
  it.each([0, 1, 8, 12])('finds a nonce with %i zero bits', async (bits) => {
    const p = await solveProof('abc', bits);
    const hash = createHash('sha256').update(`abc:${p.nonce}`).digest();
    const zeros = Math.clz32(hash.readUInt32BE(0));

    expect(p.challenge).toBe('abc');
    expect(zeros).toBeGreaterThanOrEqual(bits);
  });

  it('refuses a puzzle that would take minutes', async () => {
    await expect(solveProof('abc', 25)).rejects.toThrow('too much');
  });
});
