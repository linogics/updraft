import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const css = readFileSync('src/app.css', 'utf8');
const tokens = new Map([...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

function lum(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [lum(tokens.get(a)!), lum(tokens.get(b)!)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('design tokens', () => {
  it('keeps legacy and adds new token names', () => {
    const names = [
      '--bg',
      '--surface',
      '--surface-2',
      '--border',
      '--border-hi',
      '--text',
      '--muted',
      '--danger',
      '--warn',
      '--ok',
      '--primary',
      '--primary-hi',
      '--primary-dim',
      '--secondary',
      '--needle',
      '--climb',
      '--sink',
      '--tier-none',
      '--tier-legend',
      '--display',
      '--mono',
      '--input',
      '--primary-fg',
      '--secondary-fg',
      '--ring',
      '--radius-sm',
      '--radius',
      '--radius-lg',
      '--control-h',
      '--space-1',
      '--space-2',
      '--space-3',
      '--space-4',
      '--text-xs',
      '--text-sm',
      '--text-md',
      '--text-lg',
      '--shadow-pop'
    ];
    expect(names.filter((n) => !tokens.has(n))).toEqual([]);
  });

  it('meets WCAG contrast', () => {
    expect(contrast('--input', '--surface')).toBeGreaterThanOrEqual(3);
    expect(contrast('--input', '--bg')).toBeGreaterThanOrEqual(3);
    expect(contrast('--text', '--surface')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('--muted', '--surface')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('--primary-fg', '--primary')).toBeGreaterThanOrEqual(4.5);
  });
});
