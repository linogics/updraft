import { syncClient } from '../sync/client.svelte';

/** The client for the community calls. Throws when the server has no such feature. */
export function communityClient() {
  const api = syncClient.communityApi();
  if (!api) throw new Error('The server has no community features.');
  return api;
}
