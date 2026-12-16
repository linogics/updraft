import type { GliderDesign } from '@linogics/updraft-glider/design';

import { flightRepository } from '#lib/storage';
import { syncClient } from '#lib/sync/client.svelte';

/** The server calls at most 100 owners at once. */
const MAX_OWNERS = 100;

/**
 * The 3D designs of the pilot and of the club mates whose flights are open. The editor lives on the server's web
 * app, this only reads. A design is read again when the server tells about a change.
 */
class Designs {
  /** Designs by owner id. An owner without a design is missing. */
  byOwner = $state.raw<Record<string, GliderDesign>>({});
  /** The owner of a club flight by flight id. */
  private owners = new Map<string, string>();
  private wanted = new Set<string>();
  private run = 0;
  /** The account of the last refresh. */
  private user = '';

  /** Remembers who flew a club flight and reads the design of that pilot. */
  watchOwner(flightId: string, ownerId: string) {
    this.owners.set(flightId, ownerId);
    this.want(ownerId);
  }

  /** The design to draw on a flight, undefined when the owner made none. A flight of this account has the own design. */
  of(flightId: string): GliderDesign | undefined {
    const owner = this.owners.get(flightId) ?? syncClient.userId;

    return owner ? this.byOwner[owner] : undefined;
  }

  /**
   * Reads the own design and the ones asked for. The cached designs show first, so they are there offline too.
   * Offline the capabilities are unknown, so only a server that answered without designs hides them.
   */
  async refresh() {
    const me = syncClient.userId;
    const run = ++this.run;

    // The designs and club mates of one account are not for the next one.
    if (me && this.user && me !== this.user) {
      this.byOwner = {};
      this.wanted.clear();
    }

    this.user = me || this.user;

    if (!me || (syncClient.capabilities && !syncClient.hasGliderDesign)) {
      this.byOwner = {};
      if (me) await flightRepository.clearDesigns().catch(() => {});

      return;
    }

    const ids = [...new Set([me, ...this.wanted])].slice(0, MAX_OWNERS);
    const stale = () => run !== this.run || me !== syncClient.userId;

    // A broken cache must not stop the server read.
    const cached = await flightRepository.listDesigns(ids).catch(() => new Map<string, GliderDesign>());
    if (stale()) return;
    // What is shown already came from the server, so it wins over the cache.
    this.byOwner = { ...Object.fromEntries(cached), ...this.byOwner };
    if (!syncClient.hasGliderDesign) return;

    try {
      const found = await syncClient.getPilotDesigns(ids);
      if (stale()) return;
      this.byOwner = Object.fromEntries([...found].map(([id, r]) => [id, r.design]));
      await flightRepository.cacheDesigns(ids, found);
    } catch (err) {
      // A design is decoration. A failed read keeps the ones that are shown.
      console.error('Could not read glider designs', err);
    }
  }

  private want(ownerId: string) {
    if (this.wanted.has(ownerId)) return;
    this.wanted.add(ownerId);
    void this.refresh();
  }
}

export const designs = new Designs();
