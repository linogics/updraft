import { parseClubTask } from '@linogics/updraft-analysis/club/task';
import { optimiseTaskRoute } from '@linogics/updraft-analysis/task/route';

import { m } from '#lib/paraglide/messages';
import { type ClubTask, QuotaError } from '#lib/sync/api/http';

import { clubError } from './errors';
import { repeatable } from './repeatable';

const DAY = 86_400_000;
/** The most days a task may last, both ends counted. */
const MAX_DAYS = 31;

/** Today and the six days after it, from a `YYYY-MM-DD` day. */
export const weekFrom = (first: string) => ({
  first,
  last: new Date(Date.parse(first) + 6 * DAY).toISOString().slice(0, 10)
});

/** Why the days make no task, null when they do. */
export function daysProblem(first: string, last: string): string | null {
  const days = (Date.parse(last) - Date.parse(first)) / DAY + 1;
  if (!(days >= 1)) return m.club_task_days_order();
  return days > MAX_DAYS ? m.club_task_days_long() : null;
}

/** `today` as `YYYY-MM-DD`. Both days of the task count. */
export const taskStatus = (
  { firstDay, lastDay }: Pick<ClubTask, 'firstDay' | 'lastDay'>,
  today: string
): 'upcoming' | 'running' | 'over' => (today < firstDay ? 'upcoming' : today > lastDay ? 'over' : 'running');

/** Length and point count of the task data, null when the task cannot be scored. */
export function taskFigures(data: unknown): { metres: number; points: number } | null {
  const task = parseClubTask(data);
  if (!task) return null;

  return { metres: optimiseTaskRoute(task.points, task.task).distance, points: task.points.length };
}

export interface CreateApi {
  createClubTask(
    clubId: string,
    id: string,
    name: string,
    data: object,
    firstDay: string,
    lastDay: string
  ): Promise<void>;
}

export const createError = (e: unknown): string => (e instanceof QuotaError ? m.club_task_full() : clubError(e));

/** Creates tasks. A retry of the same content keeps its id, so a lost answer does not create the task twice. */
export const taskCreator = (api: () => CreateApi) =>
  repeatable((id, clubId: string, name: string, data: object, firstDay: string, lastDay: string) =>
    api().createClubTask(clubId, id, name, data, firstDay, lastDay)
  );
