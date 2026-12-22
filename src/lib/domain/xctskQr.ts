import { type TaskMeta, type TaskPoint } from '@linogics/updraft-analysis/task/model';

import { readXctsk, writeTaskQr } from './task';

/** Text of the XCTrack QR code of a task, starting with `XCTSK:`. */
export const encodeTaskQr = (points: TaskPoint[], task: TaskMeta): string => writeTaskQr(points, task);

/** Task of a scanned or pasted QR text. Throws an error with a message for the user. */
export const decodeTaskQr = (text: string): { points: TaskPoint[]; task: TaskMeta } => readXctsk(text);
