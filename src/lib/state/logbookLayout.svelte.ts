import { PageLayout } from './pageLayout.svelte';

export const logbookLayout = new PageLayout(
  'logbookLayout',
  { main: ['upload', 'flights', 'breakdown'], side: ['sync', 'backup', 'trends', 'achievements', 'xc'] },
  ['sync', 'backup', 'xc']
);
