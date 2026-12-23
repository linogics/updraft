import { describe, expect, it, vi } from 'vitest';

import { m } from '#lib/paraglide/messages';
import { QuotaError } from '#lib/sync/api/http';

import { createError, daysProblem, taskCreator, taskFigures, taskStatus, weekFrom } from './tasks';

describe('task days', () => {
  it('offers today and the six days after it', () => {
    expect(weekFrom('2026-12-28')).toEqual({ first: '2026-12-28', last: '2027-01-03' });
  });

  it('knows whether a task runs, is over or has not begun, both days included', () => {
    const status = (today: string) => taskStatus({ firstDay: '2026-07-02', lastDay: '2026-07-04' }, today);

    expect(['2026-07-01', '2026-07-02', '2026-07-04', '2026-07-05'].map(status)).toEqual([
      'upcoming',
      'running',
      'running',
      'over'
    ]);
  });

  it('takes 1 to 31 days in order', () => {
    expect(daysProblem('2026-07-01', '2026-07-01')).toBeNull();
    expect(daysProblem('2026-07-01', '2026-07-31')).toBeNull();
    expect(daysProblem('2026-07-01', '2026-08-01')).toBe(m.club_task_days_long());
    expect(daysProblem('2026-07-02', '2026-07-01')).toBe(m.club_task_days_order());
    expect(daysProblem('', '2026-07-01')).toBe(m.club_task_days_order());
  });
});

describe('taskFigures', () => {
  const points = [
    { lat: 47.5, lon: 11.1 },
    { lat: 47.5, lon: 11.233 }
  ];

  it('gives the task distance and the number of points', () => {
    const f = taskFigures({ points })!;

    expect(f.points).toBe(2);
    expect(f.metres).toBeGreaterThan(9000);
    expect(f.metres).toBeLessThan(10_000);
  });

  it('gives nothing for data that cannot be scored', () => {
    expect(taskFigures(null)).toBeNull();
    expect(taskFigures({ points: [points[0]] })).toBeNull();
  });
});

describe('taskCreator', () => {
  it('keeps the id for a repeat and takes a new one for other days', async () => {
    const ids: string[] = [];
    const createClubTask = vi.fn(async (_: string, id: string) => {
      if (ids.push(id) === 1) throw new Error('lost');
    });
    const create = taskCreator(() => ({ createClubTask }));

    await expect(create('c', 'Week', {}, '2026-07-01', '2026-07-07')).rejects.toThrow('lost');
    await create('c', 'Week', {}, '2026-07-01', '2026-07-07');
    await create('c', 'Week', {}, '2026-07-01', '2026-07-08');

    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('says that the club has no room for a task', () => {
    expect(createError(new QuotaError())).toBe(m.club_task_full());
    expect(createError(new Error('lost'))).not.toBe(m.club_task_full());
  });
});
