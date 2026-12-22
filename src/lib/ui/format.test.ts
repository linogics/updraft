import { describe, expect, it } from 'vitest';

import {
  formatAirtime,
  formatClock,
  formatDate,
  formatDateTime,
  formatDuration,
  formatElapsed,
  formatPercent
} from './format';

describe('format', () => {
  it('formats airtime as minutes or hours with minutes', () => {
    expect(formatAirtime(35 * 60_000)).toBe('35\u00a0min');
    expect(formatAirtime(95 * 60_000)).toBe('1\u00a0h\u00a035\u00a0min');
    expect(formatAirtime(180 * 60_000)).toBe('3\u00a0h\u00a000\u00a0min');
  });

  it('formats a share as a percentage without a minus zero', () => {
    expect(formatPercent(0.424)).toBe('42 %');
    expect(formatPercent(-0.25)).toBe('-25 %');
    expect(formatPercent(-0.004)).toBe('0 %');
  });

  it('formats durations as seconds, minutes, or hours with minutes', () => {
    expect(formatDuration(0)).toBe('0\u00a0s');
    expect(formatDuration(45)).toBe('45\u00a0s');
    expect(formatDuration(59.7)).toBe('1\u00a0min');
    expect(formatDuration(125)).toBe('2\u00a0min');
    expect(formatDuration(3_725)).toBe('1\u00a0h\u00a002\u00a0min');
    expect(formatDuration(-5)).toBe('0\u00a0s');
  });

  it('formats elapsed time as a clock, h:mm:ss or m:ss', () => {
    expect(formatElapsed(59)).toBe('0:59');
    expect(formatElapsed(125)).toBe('2:05');
    expect(formatElapsed(3_725)).toBe('1:02:05');
  });

  it('formats a calendar date per locale without time zone shift', () => {
    expect(formatDate('2026-07-18', 'en')).toBe('Jul 18, 2026');
    expect(formatDate('2026-07-18', 'de')).toBe('18.07.2026');
    expect(formatDate('2026-01-01', 'fr')).toBe('1 janv. 2026');
    expect(formatDate('', 'en')).toBe('');
  });

  it('formats a date with time', () => {
    expect(formatDateTime(Date.UTC(2026, 6, 18, 13, 4), 'en', 'UTC')).toBe('Jul 18, 2026, 1:04 PM');
    expect(formatDateTime(Date.UTC(2026, 6, 18, 13, 4), 'de', 'UTC')).toBe('18.07.2026, 13:04');
  });

  it('formats a UTC clock time', () => {
    expect(formatClock(Date.UTC(2026, 6, 15, 13, 4, 9), 'UTC')).toBe('13:04:09');
  });
});
