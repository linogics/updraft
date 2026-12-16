# updraft/plan@1

Service `updraft/plan@1`. The planner provides it while it is open. The studio does not.
You read everything through functions, so it is always current.

## Events

Subscribe with `on(event: PlanEvent, fn: () => void): () => void`.

| Event | When it fires |
| --- | --- |
| `route` | The route changed. It fires once a dragged point is dropped, not during the drag. |
| `draft` | The route of `draft()` changed: during a point drag, on the drop and whenever `route` fires. |
| `select` | The user selected a route point on the map, also the same one again, or none. |
| `speed` | The planned speed changed. |
| `date` | The planned date changed. |
| `units` | The user changed the display units. |
| `league` | The XC scoring league changed. |

## Members

Methods marked `write` change state, the others only read.

| Member | Access | Description |
| --- | --- | --- |
| `points(): readonly Readonly<RoutePoint>[]` | read | The route. The same frozen array until the route changes. |
| `draft(): readonly Readonly<RoutePoint>[]` | read | The route as the map shows it. While the user drags a point, it has the point at the pointer. Otherwise it is `points()`. Use it for a preview that follows the drag. The drag is not in the undo history until the drop. |
| `selected(): number \| null` | read | Index in `points()` of the route point the user selected on the map, or null. |
| `distance(): number` | read | Route length in m. |
| `speed(): number` | read | Planned speed in km/h. |
| `date(): string` | read | Planned day as `YYYY-MM-DD`, or an empty string when the plan has none. |
| `units(): Readonly<Units>` | read | The same frozen object until the user changes units. |
| `setRoute(points: readonly RoutePoint[]): void` | write | Replaces the whole route. The user can undo it in the planner as one step. An empty array clears the route. It throws when the argument is not an array or has more than 100 points. It also throws when a point lacks a finite `lat` in [-90, 90] or a finite `lon` in [-180, 180], or has a `walk` that is not a boolean. The function copies the points. |
| `league(): string` | read | Id of the active XC scoring league. Plugin leagues are `<plugin id>:<league id>`. The id is `XContest` when the chosen league was removed. |
| `leagues(): readonly Readonly<{ id: string; label: string }>[]` | read | The leagues the user can pick. The same frozen array until the list changes. |
| `setLeague(id: string): void` | write | Switches the XC league for the whole app. It is a global preference. An unknown id throws `Unknown league "x".`. |

## Types

### Units

The four display units. Values from the studio are always SI. Convert them for display.

| Field | Type | Description |
| --- | --- | --- |
| `distance` | `'km' \| 'mi' \| 'nm'` | Distances: kilometres, miles or nautical miles. |
| `alt` | `'m' \| 'ft'` | Altitudes: metres or feet. |
| `vario` | `'ms' \| 'fpm' \| 'kt'` | Climb and sink rates: m/s, feet per minute or knots. |
| `speed` | `'kmh' \| 'mph' \| 'kt'` | Speeds: km/h, mph or knots. |

### RoutePoint

A point of a planned route.

| Field | Type | Description |
| --- | --- | --- |
| `lat` | `number` | Latitude in degrees, -90 to 90. |
| `lon` | `number` | Longitude in degrees, -180 to 180. |
| `walk?` | `boolean` | True when the leg that ends at this point is walked. Absent on a flown leg. The first point never has it. When you pass a route in, a point without `walk` keeps the flag of a leg with the same start and end, and a new leg is flown. Pass `false` to make a leg flown. |
