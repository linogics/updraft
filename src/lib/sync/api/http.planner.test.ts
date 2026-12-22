import { Code, ConnectError } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { Feature } from '../gen/updraft/v1alpha1/meta_pb';
import { PathPlace_Kind, PlannerDataService } from '../gen/updraft/v1alpha1/planner_pb';
import { withFake } from './fake-features';
import { SyncApi } from './http';
import { createMemoryServer } from './memory-server';

const seen: Record<string, unknown> = {};
const kit = createMemoryServer({ tokens: { a: 'acc-a' } });
const handle = withFake(kit, {
  features: [Feature.PLANNER_DATA, Feature.PATH_NETWORK],
  routes: (router) =>
    router
      .rpc(PlannerDataService.method.getXcZones, (req) => {
        seen.zones = req;
        if (req.area?.north === 99) throw new ConnectError('too many', Code.InvalidArgument);

        return {
          modelRunMs: 1000n,
          zones: [
            {
              id: 'z1',
              lat: 46.125,
              lon: 7.125,
              elevationM: 1800,
              hours: [
                { timeMs: 2000n, thermalMs: 2.5, ceilingAglM: 2500, windMs: 4, windDir: 270, cloudLow: 10, rainMm: 0.2 }
              ]
            }
          ]
        };
      })
      .rpc(PlannerDataService.method.getValleyWinds, (req) => {
        seen.winds = req;
        return {
          segments: [
            {
              id: 's1',
              lat: [1, 2],
              lon: [3, 4],
              depthM: 800,
              widthM: 2000,
              sunShare: [0.5],
              slopeAspect: 90,
              riseM: 120
            }
          ]
        };
      })
      .rpc(PlannerDataService.method.getPathNetwork, (req) => {
        seen.paths = req;
        return {
          tiles: [
            {
              row: 1366,
              column: 1878,
              nodeId: [900n, 5n],
              nodeLat: [4660000, 100],
              nodeLon: [780000, -50],
              nodeHeight: [800, 950],
              edgeFrom: [1, 0],
              edgeTo: [0, 1],
              edgeLengthM: [120, 300],
              edgeAscentM: [0, 160],
              edgeDescentM: [150, 10],
              edgeDifficulty: [2, 0],
              edgePoints: [0, 2],
              pointLat: [10, 20],
              pointLon: [-1, -2],
              places: [{ kind: PathPlace_Kind.TAKEOFF, name: 'Start', node: 1 }, { node: 0 }]
            }
          ]
        };
      })
});
// No token, the data is public.
const api = new SyncApi({ url: 'http://sync.test', fetch: (i, n) => handle(new Request(i, n)) });
const area = { south: 46, west: 7, north: 47, east: 8 };

describe('SyncApi planner data', () => {
  it('announces the feature', async () => {
    expect((await api.capabilities()).features).toContain(Feature.PLANNER_DATA);
  });

  it('reads zones without a session', async () => {
    const res = await api.getXcZones(area);
    expect(seen.zones).toMatchObject({ area });
    expect(res.modelRun).toBe(1000);
    expect(res.zones[0]).toMatchObject({ id: 'z1', elevation: 1800 });
    expect(res.zones[0].hours[0]).toMatchObject({
      t: 2000,
      thermal: 2.5,
      ceiling: 2500,
      windDir: 270,
      rain: 0.2,
      storm: 0
    });
  });

  it('passes on a refused area', async () => {
    await expect(api.getXcZones({ ...area, north: 99 })).rejects.toMatchObject({ code: Code.InvalidArgument });
  });

  it('reads valley segments with their line points', async () => {
    const [s] = await api.getValleyWinds(area);
    expect(s).toMatchObject({ id: 's1', depth: 800, width: 2000, aspect: 90, rise: 120, sunShare: [0.5] });
    expect(s.points).toEqual([
      { lat: 1, lon: 3 },
      { lat: 2, lon: 4 }
    ]);
  });

  it('reads path tiles with differences turned into positions', async () => {
    const [t] = await api.getPathNetwork(area);
    expect(seen.paths).toMatchObject({ area });
    expect(t).toEqual({
      row: 1366,
      column: 1878,
      nodes: [
        { id: 900, lat: 46.6, lon: 7.8, height: 800 },
        { id: 905, lat: 46.601, lon: 7.7995, height: 950 }
      ],
      edges: [
        { from: 1, to: 0, distance: 120, ascent: 0, descent: 150, difficulty: 2, line: [] },
        {
          from: 0,
          to: 1,
          distance: 300,
          ascent: 160,
          descent: 10,
          difficulty: 0,
          line: [
            { lat: 46.6001, lon: 7.79999 },
            { lat: 46.6003, lon: 7.79997 }
          ]
        }
      ],
      places: [{ kind: 'takeoff', name: 'Start', node: 1 }]
    });
  });
});
