/** More than this takes minutes on a phone, the spec does not allow it. */
const MAX_BITS = 24;
/** Hashes in flight. The browser hashes off the main thread, so the page stays responsive between batches. */
const BATCH = 1024;

/** Finds the nonce of a sign up challenge: the SHA-256 of `challenge:nonce` starts with `bits` zero bits. */
export async function solveProof(challenge: string, bits: number): Promise<{ challenge: string; nonce: string }> {
  if (bits > MAX_BITS) throw new Error('The server asks for too much proof of work.');

  const text = new TextEncoder();
  for (let from = 0; ; from += BATCH) {
    const hashes = await Promise.all(
      Array.from({ length: BATCH }, (_, i) => crypto.subtle.digest('SHA-256', text.encode(`${challenge}:${from + i}`)))
    );
    // A shift by 32 is a shift by 0 in JavaScript, so zero bits need their own case.
    const hit = hashes.findIndex((h) => bits <= 0 || new DataView(h).getUint32(0) >>> (32 - bits) === 0);
    if (hit >= 0) return { challenge, nonce: String(from + hit) };
  }
}
