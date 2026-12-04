// Test helper: puts fake RPCs of features the kit does not offer in front of a kit handler.
// The fake announces its features in GetCapabilities. Every other call goes to the kit.
import { fromBinary, toBinary } from '@bufbuild/protobuf';
import type { ConnectRouter } from '@connectrpc/connect';

import { type Feature, GetCapabilitiesResponseSchema } from '../gen/updraft/v1alpha1/meta_pb';
import { fetchHandler } from './memory-server';

type Handle = (req: Request) => Promise<Response>;

export interface Fake {
  /** The features the fake serves. */
  features: Feature[];
  /** Registers the fake RPCs one by one with `router.rpc`, so the kit keeps the other RPCs of the service. */
  routes: (router: ConnectRouter) => void;
}

export function withFake(kit: Handle, fake: Fake): Handle {
  const fakes = fetchHandler(fake.routes);

  return async (req) => {
    if (new URL(req.url).pathname.endsWith('.MetaService/GetCapabilities')) {
      const res = await kit(req);
      const caps = fromBinary(GetCapabilitiesResponseSchema, new Uint8Array(await res.arrayBuffer()));
      caps.features.push(...fake.features);
      return new Response(toBinary(GetCapabilitiesResponseSchema, caps), { status: res.status, headers: res.headers });
    }

    const res = await fakes(req.clone());
    return res.status === 404 ? kit(req) : res;
  };
}
