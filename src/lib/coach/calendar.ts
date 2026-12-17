/** Minutes of airtime in a day from which the next shade starts. Any flight gets the first one. */
export const SHADE_MINUTES = [30, 60, 180] as const;

export interface CalendarDay {
  /** YYYY-MM-DD. */
  date: string;
  day: number;
  flights: number;
  minutes: number;
  /** 0 without a flight, then 1 to 4. */
  level: number;
}

export interface CalendarMonth {
  /** YYYY-MM. */
  month: string;
  /** Empty cells before the first day, weeks start on Monday. */
  offset: number;
  days: CalendarDay[];
}

interface Flown {
  date: string;
  startTime: number;
  endTime: number;
}

export function flyingYears(flights: readonly Flown[]): string[] {
  return [...new Set(flights.map((f) => f.date.slice(0, 4)))].sort().reverse();
}

export function calendarYear(flights: readonly Flown[], year: string): CalendarMonth[] {
  const byDate = new Map<string, { flights: number; minutes: number }>();
  for (const f of flights) {
    const d = byDate.get(f.date) ?? { flights: 0, minutes: 0 };
    d.flights++;
    d.minutes += (f.endTime - f.startTime) / 60_000;
    byDate.set(f.date, d);
  }

  return Array.from({ length: 12 }, (_, m) => {
    const month = `${year}-${String(m + 1).padStart(2, '0')}`;
    const first = new Date(`${month}-01T00:00:00Z`);
    const count = new Date(Date.UTC(Number(year), m + 1, 0)).getUTCDate();
    const days = Array.from({ length: count }, (_, i) => {
      const date = `${month}-${String(i + 1).padStart(2, '0')}`;
      const d = byDate.get(date) ?? { flights: 0, minutes: 0 };
      const level = d.flights ? 1 + SHADE_MINUTES.filter((from) => d.minutes >= from).length : 0;
      return { date, day: i + 1, ...d, level };
    });
    return { month, offset: (first.getUTCDay() + 6) % 7, days };
  });
}
