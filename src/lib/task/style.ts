import type { TaskPoint } from '@linogics/updraft-analysis/task/model';

/** Cylinder colours shared by the 2D and 3D task overlays. */
const TASK_COLORS = { turnpoint: '#ffffff', sss: '#2ecc71', ess: '#ff9f1c', goal: '#ff4d4d' } as const;

/** Colour of point `i` of `n`. The last point is the goal. */
export const pointColor = (p: TaskPoint, i: number, n: number): string =>
  i === n - 1 ? TASK_COLORS.goal : p.type === 'sss' || p.type === 'ess' ? TASK_COLORS[p.type] : TASK_COLORS.turnpoint;
