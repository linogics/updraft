# `studio` plugin: API reference

Generated from `api.d.ts`, do not edit.

A panel in a dock, apiVersion 2.

## Members

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | `vendor/name`. Each part must match `[a-z0-9-]{1,40}`, for example `acme/wind-panel`. It must be unique among plugins and built-in panels. It must not change, because it identifies the panel in the saved layout. The vendor `updraft` is reserved for bundled plugins. |
| `name` | `string` | Must not be blank. The studio shows it as the panel title, in the Panels menu and in the export dialogs. |
| `kind` | `'studio'` | Must be `'studio'`. |
| `apiVersion` | `2` | Must be `2`. Any other value is refused with `Unsupported apiVersion X, this studio supports 2.`. |
| `dock` | `PluginDock` | The dock the panel starts in. |
| `hosts?` | `PluginHost[]` | Pages that show the panel. The default is `['studio']`. The list must not be empty and must not have duplicates. |
| `mount` | `(el: HTMLElement, ctx: PluginContext): void \| (() => void)` | The studio calls it each time it shows the panel, with a fresh `el` and `ctx`. `el` is an empty div that fills the panel body. Write to it with `textContent` or DOM calls, not `innerHTML`, when the text comes from flight files. The studio calls the returned function once, when the panel is hidden or the plugin is removed. In that function, stop timers, listeners and anything else that you started. |
| `drawExport?` | `?(ctx2d: CanvasRenderingContext2D, time: number): void` | Paints onto image and video exports. `ctx2d` is the 2D context of the export frame. `time` is the studio playback time of that frame in ms. It must be synchronous. The studio ignores a returned promise. The frame size is `ctx2d.canvas.width` by `ctx2d.canvas.height`. The studio restores the canvas state after each plugin. This function has no `ctx`. To get flight data, keep the studio service from `mount` in a module variable. |
| `watch?` | `?(ctx: PluginContext, status: (s: PanelStatus \| null) => void): void \| (() => void)` | Runs while the panel is in the page layout, folded or open, on each page in `hosts`. It runs without `mount` and has its own `ctx`. Call `status` to show a short badge on the panel header, `null` clears it. Text over 40 characters is cut and blank text clears. The studio calls the returned function when the panel leaves the layout or the page closes. |
| `provides?` | `Record<string, ServiceProvision>` | Services that this plugin offers, by name `vendor/service@major`. Each part must match `[a-z0-9-]{1,40}`. Each service comes with its `schema`. The first provider of a name wins. The app refuses a second provider. The vendor `updraft` is reserved. Removing the plugin removes its services. |
| `requires?` | `string[]` | Services that this plugin uses. `ctx.use` gives out only these services. |

## Types

### PluginDock

A dock that can hold a panel. The user can move the panel afterwards.

```ts
type PluginDock = 'left' | 'right' | 'bottom';
```

### PluginHost

A page that can show a panel. `'plan'` is the XC planner.

```ts
type PluginHost = 'studio' | 'plan';
```

### NeedKind

Background work that a plugin can request from the studio. `'xc'` scores the flights. `'ground'` loads ground heights.

```ts
type NeedKind = 'xc' | 'ground';
```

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

### PluginContext

The object that a mounted studio plugin receives. Data comes from services, see `StudioService`. The object is frozen.

| Field | Type | Description |
| --- | --- | --- |
| `use` | `<T = unknown>(name: string): T` | Returns a service that is named in the `requires` of the plugin. Any other name throws `Service "x" is not in requires.`. A missing provider also throws. In that case the studio does not mount the panel at all. The user sees which services are missing. |
| `overlay` | `HTMLDivElement` | A div over the 3D and 2D views. The plugin owns it. It has `position: absolute` and fills the views. It has `pointer-events: none`, so clicks pass through. Set `pointer-events: auto` on your own children that need clicks. The studio removes it on unmount. In the planner, it covers the map. |
| `need` | `(kind: NeedKind): () => void` | Asks the studio to run background work while the plugin is mounted. Returns a release function. The studio releases every need on unmount. Any other `kind` throws. In the planner, it throws `need is not available in the planner.`. |

### PanelStatus

A short badge on the panel header, set through `StudioPlugin.watch`.

| Field | Type | Description |
| --- | --- | --- |
| `text` | `string` | The badge text. Text over 40 characters is cut. |
| `level` | `'info' \| 'warn'` | `'warn'` stands out, `'info'` is quiet. |
