import type { GliderDesign } from '@linogics/updraft-glider/design';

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

  /** Reads the own design and the ones asked for. Does nothing without a server that offers designs. */
  async refresh() {
    if (!syncClient.hasGliderDesign) {
      this.byOwner = {};

      return;
    }

    const run = ++this.run;
    const ids = [...new Set([syncClient.userId, ...this.wanted])].filter(Boolean).slice(0, MAX_OWNERS);

    try {
      const found = await syncClient.getPilotDesigns(ids);

      if (run === this.run) {
        this.byOwner = Object.fromEntries([...found].map(([id, r]) => [id, r.design]));
      }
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
