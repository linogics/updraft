import type { CoachFigures, CoachItem } from './figures';

/** Figures of a flight with nothing in it, for tests. */
export const noFigures = (): CoachFigures => ({
  seconds: { thermalling: 0, gliding: 0, searching: 0 },
  circles: 0,
  bank: { sum: 0, n: 0 },
  radius: { sum: 0, n: 0 },
  centring: { sum: 0, n: 0 },
  leftS: 0,
  rightS: 0,
  circleS: 0,
  climbM: 0,
  bands: [0, 1, 2, 3].map(() => ({ n: 0, s: 0, climbM: 0 })),
  thermalS: 0,
  weakS: 0
});

export const monthFlight = (date: string, figures: Partial<CoachFigures> = {}, id = date): CoachItem => ({
  id,
  date,
  figures: { ...noFigures(), ...figures }
});
