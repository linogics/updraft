import type { BadgeUnit as PkgBadgeUnit } from '@linogics/updraft-analysis/badges/builtin';
import type { BadgeFlight as PkgBadgeFlight } from '@linogics/updraft-analysis/badges/progress';
import type { Fix as PkgFix, Flight as PkgFlight } from '@linogics/updraft-analysis/domain/model';
import type { LeagueRule as PkgLeagueRule } from '@linogics/updraft-analysis/xc/types';
import { expectTypeOf, it } from 'vitest';

import type { BadgeFlight, BadgeUnit, Fix, Flight, LeagueRule } from './api';

// The package declares its own copies so it stands alone. The compiler fails here when they drift apart.
it('keeps the package types equal to the plugin API', () => {
  expectTypeOf<PkgLeagueRule>().toEqualTypeOf<LeagueRule>();
  expectTypeOf<PkgBadgeFlight>().toEqualTypeOf<BadgeFlight>();
  expectTypeOf<PkgBadgeUnit>().toEqualTypeOf<BadgeUnit>();
  expectTypeOf<PkgFix>().toEqualTypeOf<Fix>();
  expectTypeOf<Omit<PkgFlight, 'club'>>().toEqualTypeOf<Flight>();
});
