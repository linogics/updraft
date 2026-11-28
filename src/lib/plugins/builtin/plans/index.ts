import { m } from '#lib/paraglide/messages';
import { PLAN_STATE_SERVICE } from '#lib/plan/planService.svelte';

import { componentPlugin } from '../componentPlugin';
import PlansPanel from './PlansPanel.svelte';

export default componentPlugin(
  {
    id: 'updraft/plans',
    name: m.plans_title(),
    dock: 'right',
    hosts: ['plan'],
    state: { service: PLAN_STATE_SERVICE, prop: 'plan' }
  },
  PlansPanel
);
