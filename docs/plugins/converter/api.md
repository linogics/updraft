# `converter` plugin: API reference

Generated from `api.d.ts`, do not edit.

One track file format, apiVersion 1. A plugin reads its format, writes its format, or does both.
The app converts through its own flight model. Data that has no field in `PluginTrack` is lost.

## Members

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | `vendor/name`. Each part must match `[a-z0-9-]{1,40}`. It must be unique among plugins. The vendor `updraft` is reserved for bundled plugins. |
| `name` | `string` | Must not be blank. |
| `kind` | `'converter'` | Must be `'converter'`. |
| `apiVersion` | `1` | Must be `1`. |
| `label` | `string` | Format name shown to the user, for example `IGC`. Not blank. |
| `extensions` | `string[]` | Lower case file extensions without the dot. Each has 1 to 10 characters from `[a-z0-9]`. Duplicates are not allowed. The app uses the first extension for written files. The app refuses an extension that another converter already handles. |
| `mime?` | `string` | Media type of written files. The default is `application/octet-stream`. |
| `read?` | `?(file: File): PluginTrack \| Promise<PluginTrack>` | Parses a file. When the file is not valid, throw an Error with a message for the user. The app validates the result. |
| `write?` | `?(track: PluginTrack): string \| Uint8Array` | Builds the file content. The app stores text as UTF-8. |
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

### PluginTrack

A track as plugins see it. Times are in Unix ms, altitudes in m and positions in degrees.

| Field | Type | Description |
| --- | --- | --- |
| `pilot` | `string` | Pilot name. |
| `glider` | `string \| null` | Glider name, or null when unknown. |
| `site` | `string \| null` | Takeoff site name, or null when unknown. |
| `date` | `string` | Flight date, `YYYY-MM-DD`. |
| `fixes` | `readonly Readonly<{ t: number; lat: number; lon: number; alt: number }>[]` | At least one fix. `t` never decreases. |
