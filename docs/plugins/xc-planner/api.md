# `xc-planner` plugin: API reference

Generated from `api.d.ts`, do not edit.

An extension of the XC planner, apiVersion 1. It is headless. It adds export buttons and scoring leagues.

## Members

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | `vendor/name`. Each part must match `[a-z0-9-]{1,40}`. It must be unique among plugins. The vendor `updraft` is reserved for bundled plugins. |
| `name` | `string` | Must not be blank. |
| `kind` | `'xc-planner'` | Must be `'xc-planner'`. |
| `apiVersion` | `1` | Must be `1`. |
| `exports?` | `PlanExport[]` | Task file formats, 1 to 10. Extensions must be unique within the plugin. Other plugins may reuse them. |
| `leagues?` | `PlanLeague[]` | XC scoring leagues, 1 to 20. They apply everywhere the app scores. The plugin must have at least one of `exports` and `leagues`. |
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

### PlanTurnpoint

One turnpoint of a planned route. The last point of a route is always the goal.

| Field | Type | Description |
| --- | --- | --- |
| `lat` | `number` | Latitude in degrees. |
| `lon` | `number` | Longitude in degrees. |
| `name?` | `string` | Name of the turnpoint. Absent when the user did not name it, then use `TP01`, `TP02` and so on. |
| `radius?` | `number` | Radius of the cylinder in metres. Absent means the default of 400 m. |
| `type?` | `'takeoff' \| 'sss' \| 'ess'` | `takeoff`, `sss` (start of speed section) or `ess` (end of speed section). Absent for a plain turnpoint. |
| `walk?` | `boolean` | True when the leg that ends at this point is walked. Absent on a flown leg. |
| `via?` | `{ lat: number; lon: number }[]` | The points of the path between the point before and this one. Absent when the walked leg is a straight line. |

### PlanTask

The task settings of a planned route. Times are UTC as `HH:MM:SS`.

| Field | Type | Description |
| --- | --- | --- |
| `sss` | `Readonly<{ /** `race`: the clock is the same for all pilots. `elapsed`: the time starts when the pilot crosses the start. */ type: 'race' \| 'elapsed'; /** Whether the pilot enters or exits the start cylinder. */ direction: 'enter' \| 'exit'; /** Start times, at most 10. */ gates: readonly string[]; }> \| null` | The start of the speed section. Null when the task has no start settings. |
| `goal` | `Readonly<{ /** `cylinder` or `line`. */ type: 'cylinder' \| 'line'; /** Time when the goal closes. Null when there is none. */ deadline: string \| null; }>` | The goal. |

### PlanRoute

A planned route as export plugins receive it.

| Field | Type | Description |
| --- | --- | --- |
| `points` | `readonly Readonly<PlanTurnpoint>[]` | Turnpoints in order, at least 2. |
| `speed` | `number` | Planned speed in km/h. |
| `task` | `PlanTask` | The task settings. |

### PlanExport

One file format that can hold a saved planned route.

| Field | Type | Description |
| --- | --- | --- |
| `label` | `string` | The export button shows it, for example `XCTrack task`. Must not be blank. |
| `extension` | `string` | Lower case file extension without the dot, 1 to 10 characters from `[a-z0-9]`. |
| `mime?` | `string` | Media type of the file. The default is `application/octet-stream`. |
| `write` | `(route: PlanRoute): string \| Uint8Array` | Builds the file content. The app stores text as UTF-8. |

### LeagueRule

One route type a league scores.

| Field | Type | Description |
| --- | --- | --- |
| `name` | `string` | The user sees it, for example `FAI triangle`. Must not be blank. |
| `type` | `'free' \| 'flat' \| 'fai' \| 'oar' \| 'oar2'` | `free`: distance via up to 3 turnpoints. `flat`: triangle. `fai`: FAI triangle. `oar`: out-and-return via 1 turnpoint. `oar2`: out-and-return via 2 turnpoints. |
| `multiplier` | `number` | Points per km. Greater than 0, at most 10. |
| `minSide?` | `number` | Shortest side of a triangle as a share of the total. Greater than 0 and below 0.5. Only `fai` has a default, 0.28. `flat` has none unless you set it. |
| `maxSide?` | `number` | Longest side of a triangle as a share of the total. Between 0 and 1. For `flat` only. Must be above `minSide`. |
| `minDistance?` | `number` | Shortest route in km that scores. 0 to 1000. |
| `closing?` | `{ fixed?: number; free?: number; relative?: number }` | Allowed closing gap for triangles and out-and-returns. `fixed` and `free` are in km, each 0 to 100. `relative` is 0 to 1. The gap is max(fixed, relative * route length). Not allowed for rules of type `free`. |
| `cylinders?` | `number` | FAI cylinders in km, 0 to 5. The scoring moves turnpoints out by this radius. |
| `decimals?` | `1 \| 2` | Decimals of the final score, 1 or 2. The default is 2. |

### PlanLeague

A scoring league made of declarative rules. Scoring therefore never runs plugin code.

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | Must be unique within the plugin and match `[a-z0-9-]{1,40}`. The app stores it as `<plugin id>:<id>`. |
| `label` | `string` | The league pickers show it. Must not be blank. |
| `rules` | `LeagueRule[]` | 1 to 10 rules. The rule with the best score wins. |
