import { pilotColor } from './colors';

/** A stable palette colour for a tag, the same text always gives the same colour. Case is ignored. */
export function tagColor(tag: string): string {
  let h = 0;
  for (const c of tag.trim().toLowerCase()) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return pilotColor(h % 8);
}
