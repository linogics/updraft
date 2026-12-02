import { mount, unmount } from 'svelte';

import { m } from '#lib/paraglide/messages';
import type { AnalysisService } from '#lib/studio/analysisService.svelte';
import type { StudioPlugin } from '#lib/studio/plugins';
import type { StudioService } from '#lib/studio/studioService.svelte';

import EfficiencyPanel from './EfficiencyPanel.svelte';

/** The built-in Efficiency panel compares the loaded pilots, read through services only. */
const plugin: StudioPlugin = {
  id: 'updraft/efficiency',
  name: m.panel_efficiency(),
  kind: 'studio',
  apiVersion: 2,
  dock: 'right',
  requires: ['updraft/studio@1', 'updraft/flight-analysis@1'],
  mount(el, ctx) {
    const app = mount(EfficiencyPanel, {
      target: el,
      props: {
        studio: ctx.use<StudioService>('updraft/studio@1'),
        analysis: ctx.use<AnalysisService>('updraft/flight-analysis@1')
      }
    });

    return () => void unmount(app);
  }
};

export default plugin;
