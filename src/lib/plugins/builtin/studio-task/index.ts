import { m } from '#lib/paraglide/messages';

import { componentPlugin } from '../componentPlugin';
import StudioTaskPanel from './StudioTaskPanel.svelte';

export default componentPlugin(
  { id: 'updraft/studio-task', name: m.task_title(), dock: 'right', hosts: ['studio'], state: null },
  StudioTaskPanel
);
