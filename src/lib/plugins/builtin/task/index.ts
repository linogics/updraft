import { m } from '#lib/paraglide/messages';
import { PLAN_STATE_SERVICE } from '#lib/plan/planService.svelte';

import { componentPlugin } from '../componentPlugin';
import TaskPanel from './TaskPanel.svelte';

export default componentPlugin(
  {
    id: 'updraft/task',
    name: m.task_title(),
    dock: 'right',
    hosts: ['plan'],
    state: { service: PLAN_STATE_SERVICE, prop: 'plan' }
  },
  TaskPanel
);
