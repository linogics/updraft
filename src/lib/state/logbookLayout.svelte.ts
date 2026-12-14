import { PageLayout } from './pageLayout.svelte';

export const logbookLayout = new PageLayout(
  'logbookLayout',
  { main: ['upload', 'flights', 'breakdown'], side: ['gliders', 'sync', 'backup', 'trends', 'achievements', 'xc'] },
  ['gliders', 'sync', 'backup', 'xc']
);
