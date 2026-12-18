import { m } from '#lib/paraglide/messages';

import { componentPlugin } from '../componentPlugin';
import LivePanel from './LivePanel.svelte';

export default componentPlugin(
  { id: 'updraft/live', name: m.livetrack_title(), dock: 'right', hosts: ['studio'], state: null },
  LivePanel
);
