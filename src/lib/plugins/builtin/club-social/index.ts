import { m } from '#lib/paraglide/messages';

import { componentPlugin } from '../componentPlugin';
import ClubSocialPanel from './ClubSocialPanel.svelte';

export default componentPlugin(
  { id: 'updraft/club-social', name: m.social_panel_title(), dock: 'right', hosts: ['studio'] },
  ClubSocialPanel
);
