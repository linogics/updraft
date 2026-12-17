import { PageLayout } from './pageLayout.svelte';

export const logbookLayout = new PageLayout(
  'logbookLayout',
  {
    main: ['upload', 'flights', 'breakdown', 'coach'],
    side: ['gliders', 'sync', 'backup', 'trends', 'achievements', 'xc']
  },
  ['coach', 'gliders', 'sync', 'backup', 'xc']
);
