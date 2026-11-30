import { m } from '#lib/paraglide/messages';

import { componentPlugin } from '../componentPlugin';
import TaskLivePanel from './TaskLivePanel.svelte';

export default componentPlugin(
  { id: 'updraft/task-live', name: m.live_title(), dock: 'right', hosts: ['studio'] },
  TaskLivePanel
);
