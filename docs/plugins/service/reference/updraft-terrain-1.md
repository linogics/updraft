# updraft/terrain@1

Service `updraft/terrain@1`. Ground heights from the open terrain tiles of the app, about 10 m per pixel in the Alps.
The app provides it on every page. Methods return promises that reject when the tiles cannot load.

## Members

Methods marked `write` change state, the others only read.

| Member | Access | Description |
| --- | --- | --- |
| `heights(points: readonly { lat: number; lon: number }[]): Promise<number[]>` | read | Ground height in m MSL under each point, in the same order. It throws for more than 2000 points, for points that cover more than 128 terrain tiles (a tile is about 3.5 km wide in the Alps), or for a point without a finite `lat` in [-85, 85] and `lon` in [-180, 180). |
| `profile(a: { lat: number; lon: number }, b: { lat: number; lon: number }, step?: number): Promise<TerrainSample[]>` | read | The ground along the straight line from `a` to `b`, every `step` m (default 50, at least 10), both ends included. At most 500 samples, so long lines get a wider step. It throws when the samples cover more than 128 terrain tiles. |

## Types

### TerrainSample

The ground under one point of a line.

| Field | Type | Description |
| --- | --- | --- |
| `lat` | `number` | Latitude in degrees. |
| `lon` | `number` | Longitude in degrees. |
| `distance` | `number` | Distance from the start of the line in m. |
| `height` | `number` | Ground height in m MSL. |
