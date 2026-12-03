import { BUILTIN_BADGES } from '@linogics/updraft-analysis/badges/builtin';

import type { BadgePlugin } from '../badgeKind';

export default {
  id: 'updraft/badges',
  name: 'Badges',
  kind: 'badge',
  apiVersion: 1,
  badges: [...BUILTIN_BADGES]
} satisfies BadgePlugin;
