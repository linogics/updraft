# `badge` plugin: API reference

Generated from `api.d.ts`, do not edit.

A set of badges, apiVersion 1. It is headless. The app shows the tiers that a pilot reached.

## Members

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | `vendor/name`. Each part must match `[a-z0-9-]{1,40}`. It must be unique among plugins. The vendor `updraft` is reserved for bundled plugins. |
| `name` | `string` | Must not be blank. |
| `kind` | `'badge'` | Must be `'badge'`. |
| `apiVersion` | `1` | Must be `1`. |
| `badges` | `BadgeDef[]` | 1 or more. The ids must be unique within the plugin. |
| `provides?` | `Record<string, ServiceProvision>` | Services that this plugin offers, by name `vendor/service@major`. Each part must match `[a-z0-9-]{1,40}`. Each service comes with its `schema`. The first provider of a name wins. The app refuses a second provider. The vendor `updraft` is reserved. Removing the plugin removes its services. |
| `requires?` | `string[]` | Services that this plugin uses. `ctx.use` gives out only these services. |

## Types

### ServiceContext

The object that a service factory receives.

| Field | Type | Description |
| --- | --- | --- |
| `use` | `<T = unknown>(name: string): T` | Returns another service that this service depends on. The studio builds it on first use. A cycle throws a clear error. |

### ServiceFactory

Builds a service on its first use. The studio caches the result, so every caller gets the same object.
Treat everything that a service returns as read only. A service may also offer write functions.
The documentation of each service lists them. The data that they return stays read only.

```ts
type ServiceFactory = (ctx: ServiceContext) => object;
```

### JsonSchema

The JSON Schema subset that describes values in a service schema. Numbers must be finite.
`$ref` can only point into `$defs` of the same service schema, as `#/$defs/Name`.

| Field | Type | Description |
| --- | --- | --- |
| `type?` | `'string' \| 'number' \| 'integer' \| 'boolean' \| 'null' \| 'object' \| 'array'` | The JSON type. `number` rejects `NaN` and infinities, `integer` is a whole number. |
| `enum?` | `(string \| number \| boolean \| null)[]` | The value must be one of these. |
| `const?` | `unknown` | The value must equal this. |
| `properties?` | `Record<string, JsonSchema>` | Schemas of the named fields of an object. Extra fields are allowed. |
| `required?` | `string[]` | Names of the fields that must be present. A present field is not `undefined`. |
| `additionalProperties?` | `boolean \| JsonSchema` | `false` forbids extra fields. A schema checks every field that is not in `properties`. |
| `items?` | `JsonSchema` | Schema of every item of an array. |
| `anyOf?` | `JsonSchema[]` | The value must match at least one of these. |
| `$ref?` | `string` | Reference to a shared schema, `#/$defs/Name`. |
| `minimum?` | `number` | Lower bound of a number, inclusive. |
| `maximum?` | `number` | Upper bound of a number, inclusive. |
| `description?` | `string` | Human readable text, shown in the API explorer. |
| `'x-kind'?` | `'function' \| 'opaque' \| 'void' \| 'promise'` | `function` is a callback or a function value. `opaque` is a host object that cannot be described and is not checked, for example the Cesium viewer. `void` is the absence of a value. `promise` is a promise whose value matches `resolves`. |
| `resolves?` | `JsonSchema` | With `x-kind: promise`, the schema of the value the promise resolves to. A rejection is not checked. |

### ServiceMethodSchema

One method of a service.

| Field | Type | Description |
| --- | --- | --- |
| `description` | `string` | What the method does. Shown in the API explorer. |
| `access` | `'read' \| 'write'` | `read` returns data and changes nothing. `write` changes state. Generated from the `@write` TSDoc tag. |
| `params` | `{ name: string; optional?: boolean; schema: JsonSchema }[]` | The parameters in call order. |
| `returns` | `JsonSchema` | The result. A method without a result returns `{ "x-kind": "void" }`. |

### ServiceSchema

The machine readable description of one service. It lists the methods with their parameters, their results and
whether they write. It also lists the events. Plugins ship it next to the factory. To make it, run
`scripts/gen-plugin-docs.mjs` on your own `.d.ts`. The app checks calls to an installed plugin against it.
A call or result that does not match throws.

| Field | Type | Description |
| --- | --- | --- |
| `name` | `string` | The service name, the same as the key in `provides`. |
| `description` | `string` | What the service is for. Shown in the API explorer. |
| `methods` | `Record<string, ServiceMethodSchema>` | The methods by name. Do not list the function `on(event, fn)`. Declare `events` instead. |
| `events?` | `Record<string, { description: string }>` | The events that `on` accepts, by name. Omit it for a service without `on`. |
| `$defs?` | `Record<string, JsonSchema>` | Shared schemas that `$ref` references. |

### ServiceProvision

What a plugin offers under one service name.

| Field | Type | Description |
| --- | --- | --- |
| `schema` | `ServiceSchema` | Describes the service, see `ServiceSchema`. |
| `create` | `ServiceFactory` | Builds the service on its first use. |

### BadgeUnit

The quantity a badge measures. Thresholds and values are SI: metres, m/s, seconds, or a plain count.

```ts
type BadgeUnit = 'distance' | 'speed' | 'duration' | 'altitude' | 'vario' | 'count';
```

### BadgeFlight

One flight as badges see it. All values are SI. Convert them for display only.

| Field | Type | Description |
| --- | --- | --- |
| `date` | `string` | Flight date, `YYYY-MM-DD`. |
| `site` | `string \| null` | Takeoff site name, or null when unknown. The name may be blank. It may differ in case between flights. |
| `glider` | `string \| null` | Glider name, or null when unknown. The name may be blank. It may differ in case between flights. |
| `durationS` | `number` | Airtime in seconds. |
| `freeDistance` | `number` | Free distance in metres. It is the larger of the free route and the distance from takeoff. |
| `maxAltMsl` | `number` | Highest altitude in metres above sea level. |
| `maxGain` | `number` | Highest altitude minus takeoff altitude, in metres. |
| `maxAgl?` | `number` | Highest height above ground in metres. Missing when no ground heights were available. |
| `bestClimb` | `number` | Best average climb of one thermal in m/s. |
| `bestThermalGain` | `number` | Biggest altitude gain of one thermal in metres. |
| `xc?` | `{ /** Route type: `free`, `flat` (flat triangle), `fai` (FAI triangle), `oar` or `oar2` (out-and-return). */ kind: string; /** Route length in metres. */ distance: number; /** Average speed in m/s from the first to the last route point. Missing for closed routes. */ speed?: number; }` | The best scored route of the flight. Missing when no route scored. |

### BadgeDef

One tiered achievement. The tier is the highest threshold that `value` reaches.

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | Must be unique within the plugin and match `[a-z0-9-]{1,40}`. |
| `label` | `string` | The user sees it, for example `Longest flight`. Must not be blank. |
| `unit` | `BadgeUnit` | The quantity that the badge measures. It tells the app how to display the value. |
| `thresholds` | `number[]` | The values for Bronze, Silver, Gold, Platinum, Diamond, Cloudbase, Stratos and Legend, in that order. There must be exactly 8 finite numbers above 0. They must increase strictly. They use the SI unit of `unit`. |
| `value` | `(flights: BadgeFlight[]): number` | The badge value over all flights of a pilot. The flights are in any order. Return a finite number of 0 or more. The value must never drop when a flight is added, as with a maximum or a count. The app counts any other result as 0. |
