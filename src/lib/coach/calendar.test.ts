import { describe, expect, it } from 'vitest';

import { calendarYear, flyingYears } from './calendar';

const flight = (date: string, minutes: number, id = date) => ({
  id,
  date,
  startTime: 0,
  endTime: minutes * 60_000
});

describe('calendar', () => {
  it('lists the flown years, newest first', () => {
    expect(flyingYears([flight('2024-03-01', 1), flight('2026-01-01', 1), flight('2024-05-01', 1)])).toEqual([
      '2026',
      '2024'
    ]);
  });

  it('has a cell for every day, with Monday as the first column', () => {
    const months = calendarYear([], '2024');
    expect(months).toHaveLength(12);
    expect(months.flatMap((m) => m.days)).toHaveLength(366);
    // 1 January 2024 is a Monday, 1 February a Thursday.
    expect([months[0].offset, months[1].offset]).toEqual([0, 3]);
  });

  it('adds up the airtime of a day and grades it', () => {
    const flights = [flight('2026-05-02', 20, 'a'), flight('2026-05-02', 20, 'b'), flight('2026-05-03', 200)];
    const [, , , , may] = calendarYear(flights, '2026');
    expect(may.days[0]).toMatchObject({ date: '2026-05-01', flights: 0, level: 0 });
    expect(may.days[1]).toMatchObject({ date: '2026-05-02', flights: 2, minutes: 40, level: 2 });
    expect(may.days[2]).toMatchObject({ level: 4 });
  });
});
