import type { Fix, Flight } from '@linogics/updraft-analysis/domain/model';

import { m } from '../../paraglide/messages';
import { toFlight } from './common';

/**
 * FlySight 1 (header row, then units row) and FlySight 2 TRACK.CSV ($COL and $GNSS rows).
 * Device velocities are ignored on purpose, speed and vario come from the position analysis.
 */
export function readFlySight(text: string, sourceName: string): Flight {
  const fixes: Fix[] = [];
  let cols: string[] | undefined;

  for (const line of text.split(/\r?\n/)) {
    const cells = line.trim().split(',');
    let data: string[] | undefined;
    if (cells[0] === '$COL' && cells[1] === 'GNSS') {
      cols = cells.slice(2);
    } else if (cells[0] === '$GNSS') data = cells.slice(1);
    else if (!cols && cells[0] === 'time') {
      cols = cells;
    } else if (cols && !cells[0].startsWith('$') && !cells[0].startsWith('(')) data = cells;
    if (!data || !cols) continue;

    const names = cols;
    const get = (name: string) => data[names.indexOf(name)];
    // gpsFix below 3 means no 3D fix.
    if (cols.includes('gpsFix') && +get('gpsFix') < 3) continue;
    fixes.push({ t: Date.parse(get('time')), lat: +get('lat'), lon: +get('lon'), alt: +get('hMSL') });
  }

  if (!fixes.length) throw new Error(m.format_flysight_no_points({ name: sourceName }));
  return toFlight(sourceName, fixes);
}
