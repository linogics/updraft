# updraft/studio@1

Service `updraft/studio@1`. The studio provides it while it is open. The planner does not.
You read every value through a function, so it is always current. Call the function again. Do not keep its result.

## Events

Subscribe with `on(event: StudioEvent, fn: () => void): () => void`.

| Event | When it fires |
| --- | --- |
| `time` | The playback time changed. |
| `flights` | The pilot list changed. A flight was added or removed, or a color, the visibility (also through `setVisible`) or a time shift changed. |
| `selection` | The selected pilot changed. |
| `units` | The user changed the display units. |
| `altRef` | The user changed the altitude reference. |
| `league` | The scoring league changed. |
| `playing` | Playback started or stopped. |
| `range` | The effective range changed. Either the timeline marks changed, or the studio start and end changed while the marks are unset. |
| `viewer` | The 3D view appeared or went away. `viewer()` now returns a different value. |

## Members

Methods marked `write` change state, the others only read.

| Member | Access | Description |
| --- | --- | --- |
| `flights(): readonly PluginFlight[]` | read | All pilots in the studio, in list order. The array stays the same frozen object until flights, colors or visibility change. |
| `time(): number` | read | Playback time in ms on the studio clock. |
| `selectedId(): string \| null` | read | Id of the selected pilot, or null. |
| `units(): Readonly<Units>` | read | The display units the user chose. The same frozen object until the user changes them. |
| `altRef(): AltRef` | read | The altitude reference the user chose for transition altitudes. |
| `seek(ms: number): void` | write | Moves playback to `ms` on the studio clock. The studio clamps it to the playable range. |
| `select(id: string): void` | write | Selects the pilot with that flight id. An unknown id is ignored. |
| `setVisible(id: string, visible: boolean): void` | write | Shows or hides the pilot with that flight id. An unknown id is ignored. Any value other than a boolean throws `Visible must be true or false.`. It fires `flights`. |
| `league(): string` | read | Id of the scoring league in use. Plugin leagues are `<plugin id>:<league id>`. The id is `XContest` when the chosen league was removed. |
| `leagues(): readonly Readonly<{ id: string; label: string }>[]` | read | All scoring leagues, bundled and from plugins. The same frozen array until the list changes. |
| `setLeague(id: string): void` | write | Switches the scoring league in the same way as the user. The scores of the old league are dropped and scoring restarts. An unknown id throws `Unknown league "x".`. Setting the current league does nothing. |
| `play(): void` | write | Starts playback. It does nothing while playback runs. At the end, it starts again from the beginning. |
| `pause(): void` | write | Stops playback. It does nothing while playback is paused. |
| `playing(): boolean` | read | Whether playback is running. |
| `range(): Readonly<{ start: number; end: number }>` | read | The in and out marks of the timeline, in ms on the studio clock. They set the video export range. Unset marks read as the studio start and end. The object stays the same frozen object until a mark or the studio range changes. |
| `setRange(start: number, end: number): void` | write | Sets both marks. Both must be finite numbers, and `start` must be before `end`. Otherwise it throws `Range start and end must be finite numbers.` or `Range start must be before end.`. The studio first clamps values outside the studio range into it. The clamped values must still be in order. A range entirely outside the studio therefore also throws `Range start must be before end.`. |
| `clearRange(): void` | write | Removes both marks, so the export covers the whole studio range. |
| `viewer(): Viewer \| null` | read | The Cesium viewer. It is null while there is no 3D view, for example in the 2D map. The `viewer` event fires when it changes. |

## Types

### AltRef

The altitude reference for transition altitudes.

```ts
type AltRef = 'msl' | 'agl';
```

### Units

The four display units. Values from the studio are always SI. Convert them for display.

| Field | Type | Description |
| --- | --- | --- |
| `distance` | `'km' \| 'mi' \| 'nm'` | Distances: kilometres, miles or nautical miles. |
| `alt` | `'m' \| 'ft'` | Altitudes: metres or feet. |
| `vario` | `'ms' \| 'fpm' \| 'kt'` | Climb and sink rates: m/s, feet per minute or knots. |
| `speed` | `'kmh' \| 'mph' \| 'kt'` | Speeds: km/h, mph or knots. |

### PluginFlight

One pilot in the studio.

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | Flight id. It is the value for `StudioService.selectedId()` and `select()`. |
| `pilot` | `string` | Pilot name. |
| `glider` | `string \| null` | Glider, if the file has one. |
| `color` | `string` | The pilot colour as a CSS colour. |
| `visible` | `boolean` | Whether the pilot is shown. |
| `fixes` | `readonly { t: number; lat: number; lon: number; alt: number }[]` | Track points sorted by time. `t` is in ms on the studio clock, so the time shifts of the pilot are already applied. `lat` and `lon` are in degrees and `alt` is in metres. The studio shares this array. Do not modify it or its objects. |
