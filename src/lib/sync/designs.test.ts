import { create } from '@bufbuild/protobuf';
import { describe, expect, it } from 'vitest';

import { withFake } from './api/fake-features';
import { SyncApi } from './api/http';
import { GliderService, PilotDesignSchema } from './gen/updraft/v1alpha1/glider_pb';
import { Feature } from './gen/updraft/v1alpha1/meta_pb';
import { BASE, newServer, serverFetch, TOKEN_A } from './testing';

const design = (kind = 'paraglider') =>
  new TextEncoder().encode(
    JSON.stringify({
      schemaVersion: 1,
      kind,
      shape: { span: 1, chord: 1, arch: 0.5 },
      colors: { main: '#e63946', accent: '#f1faee', detail: '#1d3557' },
      layers: [{ type: 'gradient' }]
    })
  );

describe('getPilotDesigns', () => {
  it('reads the designs, drops unknown layers and leaves out a design it cannot read', async () => {
    let asked: string[] = [];
    const handle = withFake(newServer(), {
      features: [Feature.CLUBS, Feature.GLIDER_DESIGN],
      routes: (router) =>
        router.rpc(GliderService.method.getPilotDesigns, (req) => {
          asked = req.owners;

          return {
            designs: [
              create(PilotDesignSchema, { ownerId: 'a', design: { data: design(), revision: 7n } }),
              create(PilotDesignSchema, { ownerId: 'b', design: { data: design('kite'), revision: 2n } })
            ]
          };
        })
    });
    const api = new SyncApi({ url: BASE, token: () => TOKEN_A, fetch: serverFetch(handle) });

    const found = await api.getPilotDesigns(['a', 'b']);

    expect(asked).toEqual(['a', 'b']);
    expect([...found.keys()]).toEqual(['a']);
    expect(found.get('a')?.revision).toBe('7');
    expect(found.get('a')?.design.layers).toEqual([]);
  });

  it('asks nothing for no owners', async () => {
    const handle = withFake(newServer(), { features: [Feature.GLIDER_DESIGN], routes: () => {} });
    const api = new SyncApi({ url: BASE, token: () => TOKEN_A, fetch: serverFetch(handle) });

    expect((await api.getPilotDesigns([])).size).toBe(0);
  });
});
