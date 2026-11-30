/** Google polyline encoding of a list of integers, without the delta step. XCTrack uses it for the `z` field of a turnpoint. */
export function encodePolyline(values: number[]): string {
  let out = '';
  for (const v of values) {
    const r = Math.round(v);
    let n = r < 0 ? ~(r << 1) : r << 1;
    while (n >= 0x20) {
      out += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
      n >>>= 5;
    }

    out += String.fromCharCode(n + 63);
  }

  return out;
}

/** Inverse of `encodePolyline`. Returns null on a truncated or invalid string. */
export function decodePolyline(text: string): number[] | null {
  const out: number[] = [];
  let n = 0;
  let shift = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i) - 63;
    if (c < 0 || c > 0x3f || shift > 30) return null;

    n |= (c & 0x1f) << shift;
    if (c >= 0x20) {
      shift += 5;
      continue;
    }

    out.push(n & 1 ? ~(n >>> 1) : n >>> 1);
    n = 0;
    shift = 0;
  }

  return shift === 0 ? out : null;
}
