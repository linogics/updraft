import { type Tier, TIERS } from '@linogics/updraft-analysis/badges/progress';

import { m } from '#lib/paraglide/messages';
import type { BadgeDef } from '#lib/plugins/badgeKind';
import type { ClubMember, ServerBadge, SyncApi } from '#lib/sync/api/http';

const BATCH = 8;

export interface ServerBadgeRow {
  owner: string;
  pilot: string;
  mine: boolean;
  badges: { def: BadgeDef; tier: Tier; value: number }[];
}

/** One row per member with the badges the server computed. A badge the app does not know is left out. */
export async function loadServerBadges(
  api: Pick<SyncApi, 'listMembers' | 'listPilotBadges'>,
  clubId: string,
  me: string,
  defs: readonly BadgeDef[]
): Promise<ServerBadgeRow[]> {
  const members: ClubMember[] = await api.listMembers(clubId);
  const rows: ServerBadgeRow[] = [];
  // A few calls at a time, so a big club does not flood the server. A member whose call fails shows no badges.
  for (let i = 0; i < members.length; i += BATCH) {
    const batch = await Promise.allSettled(
      members.slice(i, i + BATCH).map(async (member) => ({
        owner: member.id,
        pilot: member.name || m.sync_pilot_fallback(),
        mine: member.id === me,
        badges: known((await api.listPilotBadges(clubId, member.id)).badges, defs)
      }))
    );
    rows.push(...batch.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])));
  }

  const score = (r: ServerBadgeRow) => r.badges.reduce((n, b) => n + TIERS.indexOf(b.tier) + 1, 0);
  return rows.filter((r) => r.badges.length).sort((a, b) => score(b) - score(a) || a.pilot.localeCompare(b.pilot));
}

function known(badges: ServerBadge[], defs: readonly BadgeDef[]): ServerBadgeRow['badges'] {
  return badges.flatMap((b) => {
    const def = defs.find((d) => d.id === b.id);
    return def ? [{ def, tier: b.tier as Tier, value: b.value }] : [];
  });
}
