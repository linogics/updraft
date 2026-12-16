# updraft/map@1

Service `updraft/map@1`. The 2D map of the planner. The planner provides it while it is open. The studio does not.
Layers are drawn under the route. Each plugin has its own layer ids, and its layers go away when it unmounts.

## Events

Subscribe with `on(event: MapEvent, fn: () => void): () => void`.

| Event | When it fires |
| --- | --- |
| `view` | The map moved, zoomed or changed size. Positions from `project` changed. |
| `click` | The user clicked the map. Read the place with `lastClick`. The planner also handles the click as usual, unless a plugin holds `claimClicks`. |
| `move` | The pointer moved over the map or left it. Read the place with `pointer`. |

## Members

Methods marked `write` change state, the others only read.

| Member | Access | Description |
| --- | --- | --- |
| `setLayer(id: string, data: MapData, style?: MapLayerStyle): void` | read | Adds the layer `id` or replaces its data and style. It throws when `id` is not 1 to 80 characters, when `data` is not a GeoJSON feature or feature collection, when `data` has more than 50000 positions, or when the plugin already has 50 layers. Layers set before the map loads appear when it is ready. |
| `claimClicks(): () => void` | read | Takes over map clicks, for example for a pick mode. While a claim is held, a click adds no route point and moves no other planner state. `click` still fires. Returns a function that gives the clicks back. Inside a plugin the claim also ends when the plugin unmounts. |
| `removeLayer(id: string): void` | read | Removes the layer `id`. An unknown id does nothing. |
| `project(at: { lat: number; lon: number }): { x: number; y: number } \| null` | read | Pixel position on the map of a place. `x` and `y` count from the top left corner of the map. Null until the map loads. |
| `unproject(at: { x: number; y: number }): { lat: number; lon: number } \| null` | read | The place at a pixel position of the map. Null until the map loads. |
| `lastClick(): { lat: number; lon: number } \| null` | read | The place of the last click on the map. Null before the first click. |
| `pointer(): { lat: number; lon: number } \| null` | read | The place under the pointer. Null when the pointer is not over the map. |

## Types

### MapGeometry

A GeoJSON geometry. Coordinates are `[lon, lat]` like in GeoJSON.

| Field | Type | Description |
| --- | --- | --- |
| `type` | `'Point' \| 'MultiPoint' \| 'LineString' \| 'MultiLineString' \| 'Polygon' \| 'MultiPolygon'` | The geometry type. |
| `coordinates` | `number[] \| number[][] \| number[][][] \| number[][][][]` | The coordinates, nested as GeoJSON says for the type. |

### MapFeature

A GeoJSON feature.

| Field | Type | Description |
| --- | --- | --- |
| `type` | `'Feature'` | Always `'Feature'`. |
| `geometry` | `MapGeometry` | The shape. |

### MapData

GeoJSON data for a map layer: a feature or a feature collection.

| Field | Type | Description |
| --- | --- | --- |
| `type` | `'Feature' \| 'FeatureCollection'` | `'Feature'` or `'FeatureCollection'`. |
| `geometry?` | `MapGeometry` | The shape of a feature. |
| `features?` | `MapFeature[]` | The features of a collection. |

### MapLayerStyle

How a layer looks. Lines and polygon outlines use `color`, `width`, `opacity` and `dash`. Polygons are filled when `fill` is set. Points are circles.

| Field | Type | Description |
| --- | --- | --- |
| `color?` | `string` | CSS colour of lines, outlines and points. Default `#ffd400`. |
| `width?` | `number` | Line width in px, 0 to 20. Default 2. |
| `opacity?` | `number` | Opacity of lines and points, 0 to 1. Default 1. |
| `dash?` | `number[]` | Dash pattern in line widths, for example `[2, 2]`. |
| `fill?` | `string` | CSS colour of the polygon fill. No fill without it. |
| `fillOpacity?` | `number` | Opacity of the fill, 0 to 1. Default 0.2. |
| `radius?` | `number` | Radius of points in px, 1 to 30. Default 4. |
