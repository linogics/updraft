# Service plugins

A service is a named, versioned object. Plugins depend on services and never on other plugins. Because of this, a plugin that provides a service can replace another plugin that provides the same service. A `service` plugin is headless. It has no panel and only provides services. Any plugin kind can also offer services with `provides`.

- Where it runs: in the page, as plain function calls. The app imports a service plugin when it starts, because a factory is known only after the import. Studio panels wait for the import before they mount.
- How to load it: use **Panels**, then **Add plugin...** in the studio. **Add plugin** in the planner accepts only `studio` and `xc-planner` plugins.
- Reference: [API reference](api.md) for the plugin. [Services reference](reference/README.md) for the services that the app provides.

## Fields

`apiVersion` is `1`. Every field of [every kind](../README.md#module-contract) applies as well.

| Field        | Type                              | Rule                                                                                                                                                             |
| ------------ | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`       | `'service'`                       | Required.                                                                                                                                                        |
| `apiVersion` | `1`                               | Required.                                                                                                                                                        |
| `provides`   | `Record<string, ServiceProvision>` | Required and not empty. Name `vendor/service@major`, each part matches `[a-z0-9-]{1,40}`. A value is `{ schema, create }`. `create` is `(ctx) => object`.     |
| `requires`   | `string[]`                        | Optional. Services that the plugin uses.                                                                                                                         |

Validation messages:

- `Unsupported apiVersion X, services support 1.`
- `A service plugin must provide at least one service in "provides".`
- `The service name "x" must look like "vendor/service@1", with a-z, 0-9 and "-".`
- `The factory "create" of "x" must be a function.`
- `The service "x" needs a "schema" object.` and the other schema shape messages: the schema name must equal the key, `methods` must be an object, every method needs `access`, `params` and `returns`.
- `Service "x" is already provided by "y".` The app shows this message when the name is taken.
- `The service "updraft/x" is reserved, "updraft/" is for bundled plugins.`

## Rules

- Name: `vendor/service@major`, for example `updraft/studio@1`. The major version changes only when the contract breaks.
- `provides` maps a name to `{ schema, create }`. `create` is a factory `(ctx) => object`. Inside a factory, `ctx.use(name)` gets another service. A cycle throws a clear error.
- A factory runs on the first `use`. The app caches the result, and every caller gets the same object.
- The first provider of a name wins. The app refuses a second provider. Added plugins cannot provide `updraft/` names.
- A studio plugin registers its services when its panel is loaded. When you remove the plugin, its services are removed.
- Services named `updraft/*-state` hand out app internals. They are internal to bundled plugins.

Performance: a service call is a plain function call in the page. The app builds a service on first use. A service returns shared data without a copy. Treat everything that a service returns as read only and never change it. A service can also offer write functions. Examples are `setRoute` and `setLeague` of `updraft/plan@1` and `setRange` of `updraft/studio@1`. The user can undo a route that a plugin sets.

## Schemas and checked access

Every provided service has a `ServiceSchema` next to its factory. The schema lists the methods with their parameters and results. It says whether each method reads or writes. It also lists the events. The format is a subset of JSON Schema, see `ServiceSchema` and `JsonSchema` in the [API reference](api.md). A schema describes values with `type`, `enum`, `const`, `properties`, `required`, `additionalProperties`, `items`, `anyOf`, `$ref` into `$defs`, `minimum` and `maximum`. Numbers must be finite. `x-kind` marks what JSON cannot say. `function` is for callbacks. `opaque` is for host objects that cannot be described. The app does not check them. `void` is for no result.

The app checks access in these cases:

- An installed plugin (id outside `updraft/`) calls a service, through `ctx.use` or the `ctx.use` of a factory.
- An installed plugin provides the service, and the app or a bundled plugin calls it.
- Always in development and tests.

A checked call validates the parameters before the call and the result after the call. For a method that returns a promise, the app validates the resolved value (`x-kind: promise` with `resolves`). A rejection passes through unchanged. A failed check throws `Error('<service>.<method>: <message>')`, for example `updraft/studio@1.flights: flights()[0].fixes[3].lat: expected number`. `on` accepts only the declared events. A checked service exposes only the methods of its schema. The app does not check a result object again after it passed once. Services that return the same frozen object stay cheap. The app does not check calls between the app and bundled code in production, so per-frame calls stay fast.

The schemas of the services of the app are in `src/lib/plugins/schemas/`. The generated reference is in `docs/plugins/service/` on GitHub.

Consent also controls write methods. An installed plugin that calls a write method of a service that it does not provide needs a grant for that service. See Permissions in the [plugin overview](../README.md). Without the grant, the call throws `Error('<plugin id> may not change <service>. Allow it in the plugin settings.')`. Reads of required services are always allowed.

## Events

Services with state that changes have `on(event, fn)`. It calls `fn` after the named event fired, at most once per animation frame. `fn` gets no payload. Read the current values through the service functions. `on` does not fire for the state at the time you subscribe, so call your draw function once yourself. `on` returns a function that stops the subscription. Every subscription that you make through a service from `ctx.use` also stops on its own when the plugin unmounts. An unknown event throws `Unknown event "x" of updraft/studio@1.`. The error box of the panel shows a handler that throws. The reference page of each service lists its events.

## Services of the app

Each service has a generated reference page with its events, members and types.

- [updraft/studio@1](reference/updraft-studio-1.md), provided by the studio. It gives flights, playback time, selection, display units, altitude reference and the Cesium viewer.
- [updraft/flight-analysis@1](reference/updraft-flight-analysis-1.md), provided by the studio. It gives statistics and transition summaries by flight id.
- [updraft/plan@1](reference/updraft-plan-1.md), provided by the planner. See the [XC planner host](../studio/README.md#the-xc-planner-host).
- [updraft/map@1](reference/updraft-map-1.md), provided by the planner. It draws GeoJSON layers on the 2D map, converts between places and pixels, and reports clicks and the pointer. Layer ids belong to the plugin that sets them, and the layers go away when it unmounts.
- [updraft/plans@1](reference/updraft-plans-1.md), provided by the planner. It gives the saved plans: list, read, create, change, open, save and delete. Methods return promises. The app asks the user before it discards unsaved changes or deletes a plan.
- [updraft/flights@1](reference/updraft-flights-1.md), provided on every page. It gives the logbook: list, read tracks, save, edit and delete flights. Methods return promises.
- [updraft/prefs@1](reference/updraft-prefs-1.md), provided on every page. It gives units, altitude reference, XC league and thermal switches.
- [updraft/sync@1](reference/updraft-sync-1.md), provided on every page. It gives the sync status and a manual sync.
- [updraft/terrain@1](reference/updraft-terrain-1.md), provided on every page. It gives ground heights in m MSL under points and along a straight line, from the open terrain tiles.
- [updraft/airspace@1](reference/updraft-airspace-1.md), provided on every page. It gives the airspaces the user shows in a box, as plain polygons with floor and ceiling, and the height of a limit over the ground.
- [updraft/glide@1](reference/updraft-glide-1.md), provided by the planner. It gives the inputs of the Glide panel and the glide ratio over the ground on a track, with the wind and the chosen glider.

## Example

[static/plugins/service/wind.js](../../../static/plugins/service/wind.js) is a headless plugin that provides `me/wind@1`. The factory returns an object with one function, `at(lat, lon, alt)`, that gives a fixed demo wind. Another plugin lists `'me/wind@1'` in `requires`. It calls `ctx.use('me/wind@1').at(...)`.

```js
export default {
  id: 'me/wind',
  name: 'Wind data',
  kind: 'service',
  apiVersion: 1,
  provides: {
    'me/wind@1': {
      schema: {
        name: 'me/wind@1',
        description: 'Wind lookup.',
        methods: {
          at: {
            description: 'The wind at a point.',
            access: 'read',
            params: [
              { name: 'lat', schema: { type: 'number' } },
              { name: 'lon', schema: { type: 'number' } },
              { name: 'alt', schema: { type: 'number' } }
            ],
            returns: { type: 'object', properties: { speed: { type: 'number' }, from: { type: 'number' } } }
          }
        }
      },
      create: () => ({ at: (lat, lon, alt) => ({ speed: 4, from: 270 }) })
    }
  }
};
```

## Document your own services

Generate the same kind of reference pages for the services that you provide. Then authors who require your service can find the pages.

1. Put the service interfaces in a `.d.ts` file, for example `wind.d.ts`. Start the TSDoc of each service interface with this line: ``Service `me/wind@1`.`` Add what the service is and where it is provided. Give every member a TSDoc comment. If a member has no comment, the generator fails.
2. For events, declare a string-literal union and give each member its own comment. Use the union as the first parameter of `on`:

   ```ts
   /** Events of `WindService.on`. */
   export type WindEvent =
     /** New wind data arrived. */
     | 'data'
     /** The user picked another altitude. */
     | 'altitude';

   /**
    * Service `me/wind@1`. Provided by the wind plugin.
    * Wind speed and direction at a point.
    */
   export interface WindService {
     /** Calls `fn` after the named event fired. Returns a function that stops it. */
     on(event: WindEvent, fn: () => void): () => void;
     /** Wind in m/s and the direction it blows from, in degrees. */
     at(lat: number, lon: number, alt: number): { speed: number; from: number };
     /**
      * Sets the altitude the user looks at.
      * @write
      */
     setAltitude(alt: number): void;
   }
   ```

   Tag every method that changes state with `@write` on its own line in the TSDoc. A method without the tag counts as `read`.

3. Download the generator and run it. It needs only the `typescript` package, version 6 (version 7 has no JavaScript compiler API):

   ```sh
   npm i -D typescript@6
   curl -O https://raw.githubusercontent.com/linogics/updraft/main/scripts/gen-plugin-docs.mjs
   node gen-plugin-docs.mjs wind.d.ts docs schemas
   ```

   The generator writes `docs/service/reference/me-wind-1.md` and `docs/service/reference/README.md`. Because of the third argument, it also writes `schemas/me-wind-1.json`. This is the `ServiceSchema` of the service. Import that JSON in your plugin as `schema`. Pass it with the factory: `provides: { 'me/wind@1': { schema, create } }`. String literal unions become `enum`. Interfaces and aliases of the file become `$defs`. Functions become `x-kind: function`. Types from other files become `x-kind: opaque`. The page also lists the interfaces and type aliases from the same file that the members use. An interface whose TSDoc contains ``Kind `name` `` also gets a page `docs/<name>/api.md`.

4. Commit the pages. Link them from your plugin README, for example `Services: [me/wind@1](docs/service/reference/me-wind-1.md)`.
