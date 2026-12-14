# Studio plugins

A `studio` plugin adds a panel to a dock of the studio. With `hosts`, the panel can also show in the XC planner. The panel gets the flights, the playback time, the selection, the units and the Cesium viewer through services. It can draw an overlay over the views. It can also paint into image and video exports.

- Where it runs: in the studio page (`/studio`). With `'plan'` in `hosts`, it also runs in the XC planner (`/plan`).
- How to load it: use **Panels**, then **Add plugin...** in the studio or in the planner. The app imports the module when the panel is shown, so a hidden plugin costs nothing.
- Reference: [API reference](api.md). The services that the plugin uses are in the [service reference](../service/reference/README.md).

## Fields

`apiVersion` is `2`. Every field of [every kind](../README.md#module-contract) applies as well.

| Field        | Type                                                      | Rule                                                                                                                            |
| ------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `kind`       | `'studio'`                                                | Required.                                                                                                                       |
| `apiVersion` | `2`                                                       | Required. See [Versioning](../README.md#versioning).                                                                            |
| `dock`       | `'left' \| 'right' \| 'bottom'`                           | Required. The dock where the panel starts. The user can move it afterwards.                                                     |
| `mount`      | `(el: HTMLElement, ctx: PluginContext) => void \| fn`     | Required. Called when the panel is shown. Draw into `el`. Can return a destroy function.                                        |
| `drawExport` | `(ctx2d: CanvasRenderingContext2D, time: number) => void` | Optional. Paints onto image and video exports. See [Exports](#exports).                                                         |
| `watch`      | `(ctx: PluginContext, status: (s: PanelStatus \| null) => void) => void \| fn` | Optional. Runs while the panel is in the page layout, folded or open. `status({ text, level })` shows a badge on the panel header, `null` clears it. Text over 40 characters is cut. The returned function stops it. |
| `hosts`      | `('studio' \| 'plan')[]`                                  | Optional, defaults to `['studio']`. A non-empty list without duplicates. `'plan'` also shows the panel in the XC planner.       |
| `requires`   | `string[]`                                                | Optional. The services that the panel uses, for example `updraft/studio@1`.                                                     |
| `provides`   | `Record<string, ServiceProvision>`                       | Optional. Services that the panel offers. The app registers them when the panel is loaded. See [service](../service/README.md). |

The `id` is unique among plugins and built-in panels. It identifies the panel in the saved layout. The vendor `updraft` is reserved for bundled plugins.

The dialog shows these validation messages when you add the plugin:

- `Unsupported apiVersion X, this studio supports 2.`
- `"dock" must be "left", "right" or "bottom".`
- `"hosts" must be a non-empty list of "studio" or "plan", each at most once.`
- `"mount" must be a function.`
- `"drawExport" must be a function when present.`
- `"watch" must be a function when present.`

## mount

`mount(el, ctx)`:

- `el` is an empty `div` that fills the panel body. Build your UI inside it.
- `ctx` is described below. It is frozen, so you cannot add members to it.
- The app calls the function that you return once, when the panel is hidden or the plugin is removed. Stop timers, listeners and anything else that you started. The studio cleans up event subscriptions, needs and the overlay anyway.
- When the text comes from flight files, write to `el` with `textContent` or DOM calls. Do not use `innerHTML`.

## ctx reference

| Member       | Type                               | Behavior                                                                                                                                                                                                                                              |
| ------------ | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `use(name)`  | `<T>(string) => T`                 | The service `name`. Only names in your `requires` work. Any other name throws `Service "x" is not in requires.`. A missing provider also throws. In that case the app does not mount the panel, and the user sees which services are missing.      |
| `overlay`    | `HTMLDivElement`                   | A `div` over the 3D and 2D views. The plugin owns it. It has `position: absolute`, fills the views and has `pointer-events: none`, so clicks pass through. Set `pointer-events: auto` on your own children that need clicks. The studio removes it on unmount. |
| `need(kind)` | `('xc' \| 'ground') => () => void` | Asks the studio to run background work while the plugin is mounted. `'xc'` scores the flights. `'ground'` loads ground heights. It returns a release function. The studio releases every need on unmount. Any other `kind` throws.                  |

Data comes from services and never from `ctx` itself. The studio offers `updraft/studio@1` and `updraft/flight-analysis@1`, see the [service reference](../service/reference/README.md).

## Styling

The panel `el` is in the page DOM, not in a shadow root. The app styles apply to it:

- `button`, `select`, `textarea` and text inputs get the app look: height, border, radius, font and focus ring. Checkboxes, radios, range sliders and progress bars use the brand color.
- Links get the brand color.
- To get the same look, use these elements without your own colors or borders.

Button variants. Add the class to a `button`:

| Class      | Look                                       |
| ---------- | ------------------------------------------ |
| `primary`  | Cyan fill. Use it for the main action.     |
| `ghost`    | No fill and no border until hover.         |
| `danger`   | Red text and border.                       |
| `icon`     | Square button for one icon.                |
| `link`     | Looks like a link.                         |

A `button` with `aria-pressed="true"` shows the selected look. A `button` with `role="tab"` and `aria-selected="true"` shows the tab look.

Tokens. Use them as `var(--name)` in your styles:

| Token                                                   | Use                                                  |
| ------------------------------------------------------- | ---------------------------------------------------- |
| `--bg`, `--surface`, `--surface-2`                      | Background of the page, of panels and of controls.   |
| `--text`, `--muted`                                     | Main text and secondary text.                        |
| `--border`, `--border-hi`, `--input`                    | Soft borders, strong borders and control borders.    |
| `--primary`, `--primary-hi`, `--primary-dim`, `--primary-fg` | Cyan accent, light accent, accent tint, text on cyan. |
| `--secondary`, `--secondary-fg`                         | Purple accent and text on purple.                    |
| `--danger`, `--warn`, `--ok`                            | Status colors.                                       |
| `--ring`                                                | Focus ring color.                                    |
| `--radius-sm`, `--radius`, `--radius-lg`                | Corner radius 4, 6 and 10 px.                        |
| `--control-h`                                           | Control height, 28 px.                               |
| `--space-1` to `--space-4`                              | Spacing 4, 8, 12 and 16 px.                          |
| `--text-xs`, `--text-sm`, `--text-md`, `--text-lg`      | Font size 11, 12, 13 and 16 px.                      |
| `--shadow-pop`                                          | Shadow of menus, popovers and dialogs.               |
| `--display`, `--mono`                                   | Text font and number font.                           |

The data colors (`--climb`, `--sink`, `--needle` and the `--tier-*` colors) are for flight data and badges. Do not use them for buttons or borders.

## Lifecycle

- The app knows a studio plugin only by its URL, id, name and dock. The app does not import the module until the panel is shown. The app imports installed service plugins first, because the panel can require one of their services.
- When the panel is shown, the app imports the module and calls `mount`. This also applies after a reload, if the panel was shown before. When you hide the panel from the Panels menu, or remove the plugin, the app calls your destroy function. It also removes the overlay, the subscriptions and the needs.
- When you show the panel again, the app calls `mount` again with a fresh `el` and `ctx`. The app does not evaluate the module again, so module level variables stay. Keep per-mount state inside `mount`.
- The app imports the module once per page load. After you change the file, reload the studio to get the new version.

## Errors

| Failure                                   | What the user sees                                                                        |
| ----------------------------------------- | ----------------------------------------------------------------------------------------- |
| A required service has no provider        | An error box in the plugin's panel that names the missing services. The plugin is not mounted. |
| Error in `mount`                          | An error box in the plugin's own panel: "Plugin NAME failed: MESSAGE".                    |
| Error in an `on` handler                  | The same error box. Other handlers keep running.                                          |
| Error in the destroy function             | Nothing visible. The app writes it to the browser console and cleanup continues.          |
| Error in `drawExport`                     | A message that the plugin failed while it drew and that the export left it out.           |

For the errors while you add a plugin, see [Errors](../README.md#errors).

## Exports

If the plugin has `drawExport`, the image and video export dialogs list it with its own checkbox. The user can switch it off there.

- Signature: `drawExport(ctx2d, time)`. `ctx2d` is the 2D context of the export frame. `time` is the studio playback time of that frame in ms.
- It must be synchronous. The app ignores a returned promise.
- The frame size is `ctx2d.canvas.width` by `ctx2d.canvas.height`. It depends on the export settings, so do not hard-code pixels.
- The app paints plugins on top of the studio frame, in layout order: left dock, then right dock, then bottom dock, each from top to bottom.
- Only plugins whose panel is shown take part.
- The app saves the canvas state before each plugin and restores it after each plugin. You can change fonts, styles and transforms freely.
- `drawExport` has no `ctx`. If you need flight data, keep the studio service from `mount` in a module variable. Clear the variable in your destroy function, as the example does.
- The app leaves a plugin that throws out of the rest of that export. The export continues.

## The XC planner host

A plugin with `'plan'` in `hosts` shows in the XC planner (`/plan`) after the bundled panels, in one column. The user can drag, fold and remove it there. The planner has its own Panels menu in the sidebar header. It has the same switches, Uninstall and Add plugin as the studio. The app keeps the layout per browser, separate from the studio.

`ctx` has the same shape, with these differences:

- Events come from the planner service `updraft/plan@1`, see [its reference](../service/reference/updraft-plan-1.md).
- `overlay` covers the map. To draw places on the map, use `updraft/map@1`, see [its reference](../service/reference/updraft-map-1.md). The bundled FAI triangle panel uses only `updraft/plan@1` and `updraft/map@1`.
- `need(kind)` throws `need is not available in the planner.`.
- The planner does not provide the studio services (`updraft/studio@1`, `updraft/flight-analysis@1`). A plugin that lists both hosts must not require them, or must check the host first.

A route suggestion is not an export. Use a studio plugin with `hosts: ['plan']` that calls `setRoute` of `updraft/plan@1`. Export buttons and leagues belong to the [xc-planner kind](../xc-planner/README.md).

## Examples

The app serves two examples. To try them, add `https://<host>/plugins/<file>`.

- [static/plugins/studio/example.js](../../../static/plugins/studio/example.js), served at `/plugins/studio/example.js`. It requires `updraft/studio@1` and shows the altitude and the climb of the selected pilot. It updates on the `time`, `selection` and `units` events. It writes a label into the overlay. It draws the pilot name and altitude into exports with `drawExport`. The plugin keeps the studio service from `mount` in a module variable for `drawExport`. It clears the variable in the destroy function.
- [static/plugins/studio/compass.js](../../../static/plugins/studio/compass.js), served at `/plugins/studio/compass.js`. It reads the Cesium viewer with `viewer()`. It shows the camera heading as a rose in the overlay. The rose turns with the 3D camera. A 3x3 picker sets where the rose sits. The plugin also paints the same rose into exports.

The smallest panel is the `hello.js` of the [quick start](../README.md#quick-start).

## Bundled plugins

Contributors add a panel that ships with the app as a plugin. Follow these steps:

1. Create the folder `src/lib/plugins/builtin/<name>/` with the panel component and an `index.ts`. The default export of `index.ts` is the plugin.
2. For a component that takes `{ studio }`, use `componentPlugin({ id, name, dock, requires?, hosts?, drawExport?, state? }, Component)` from `src/lib/plugins/builtin/componentPlugin.ts`. It mounts the component and reads the studio from `updraft/studio-state@1`. Only plugins with an `updraft/` id can use this service. For a component without props, pass `state: null`. It then needs no state and mounts in every host. Planner components use `state: { service: 'updraft/plan-state@1', prop: 'plan' }`.
3. Add an entry to `BUILTIN_PLUGINS` in `src/lib/plugins/builtin.ts` with the title, dock, default flags and `load: () => import('./builtin/<name>')`. The array order is the default order inside each dock. To show the panel in the planner too, add `hosts: ['studio', 'plan']`. For a planner only panel, add `['plan']`. The panel id is `plugin:<id>`. Bundled planner panels cannot be removed.

Bundled plugins can import app code directly. `src/lib/plugins/builtin/units/` is the template. `stats/` shows the service only variant. The built-in Stats panel is itself a plugin (`updraft/stats`). It uses only `updraft/studio@1` and `updraft/flight-analysis@1`. Bundled plugins cannot be removed, but the user can hide and move them like any panel.
