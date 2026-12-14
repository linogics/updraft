# updraft/airspace@1

Service `updraft/airspace@1`. The airspaces the user shows: openAIP when a key is set and own OpenAir files.
The app provides it on every page.

## Events

Subscribe with `on(event: AirspaceEvent, fn: () => void): () => void`.

| Event | When it fires |
| --- | --- |
| `change` | The user changed which airspaces are shown, the openAIP key, or the own OpenAir files. |

## Members

Methods marked `write` change state, the others only read.

| Member | Access | Description |
| --- | --- | --- |
| `features(bbox: readonly number[]): Promise<Airspace[]>` | read | The shown airspaces that touch the box `[west, south, east, north]` in degrees, with the same class and floor filter as the map. Flight information regions are left out. It throws when a side of the box is more than 3 degrees. The promise rejects when the openAIP tiles cannot load. |
| `height(limit: AirspaceLimit, ground: number, qnh?: number): number` | read | Height in m MSL of a limit over ground that is `ground` m MSL. Flight levels use `qnh`, the sea level pressure in hPa. Without it, or outside 900 to 1100 hPa, they use the standard pressure of 1013.25 hPa. |

## Types

### AirspaceLimit

A height limit of an airspace.

| Field | Type | Description |
| --- | --- | --- |
| `value` | `number` | Metres. Above the ground for `GND`, above sea level for `MSL`, pressure altitude for `STD`. |
| `ref` | `'GND' \| 'MSL' \| 'STD'` | `'GND'`, `'MSL'` or `'STD'` (a flight level). |

### Airspace

One airspace.

| Field | Type | Description |
| --- | --- | --- |
| `name` | `string` | Name as the source gives it. |
| `class` | `string` | ICAO class `A` to `G`, or `other`. |
| `color` | `string` | CSS colour the app draws it in. |
| `lower` | `AirspaceLimit` | Floor. |
| `upper` | `AirspaceLimit` | Ceiling. |
| `polygons` | `number[][][][]` | Polygons as rings of `[lon, lat]`. The first ring of a polygon is its outline, the others are holes. |
