# updraft/plans@1

Service `updraft/plans@1`. The saved plans of this browser. The planner provides it while it is open. The studio does not.
Plans sync to the server of the user like other data. Results are frozen copies.

## Events

Subscribe with `on(event: PlansEvent, fn: () => void): () => void`.

| Event | When it fires |
| --- | --- |
| `list` | Saved plans were added, changed or removed. |
| `open` | Another plan was opened or closed, or the unsaved state of the open plan changed. |

## Members

Methods marked `write` change state, the others only read.

| Member | Access | Description |
| --- | --- | --- |
| `list(): Promise<readonly SavedPlanInfo[]>` | read | All saved plans, most recently changed first. |
| `get(id: string): Promise<SavedPlanInfo \| null>` | read | One saved plan by id, or null when there is none. |
| `current(): string \| null` | read | Id of the plan that is open in the planner. Null when the planner shows a draft. |
| `dirty(): boolean` | read | True when the open plan has unsaved changes. A draft is never dirty. |
| `create(input: PlanInput): Promise<string>` | write | Stores a new plan and resolves to its id. It does not open the plan. The league, glide inputs and reach start point come from the planner now. It rejects when `input` is not an object, `points` is not an array or has more than 100 points, a point lacks a finite `lat` in [-90, 90] or a finite `lon` in [-180, 180], a `walk` is not a boolean, `name` is not a string or has more than 200 characters, `speed` is not a finite number more than 0, `note` is not a string, or `date` is not an empty string or `YYYY-MM-DD`. |
| `update(id: string, patch: Partial<PlanInput>): Promise<void>` | write | Changes the given fields of a saved plan. The input rules are the same as for `create`. An unknown id rejects with `Unknown plan "x".`. When the plan is open in the planner, the planner shows the new values. The planner keeps the unsaved state: a plan with no other unsaved changes stays saved. |
| `open(id: string): Promise<void>` | write | Opens a saved plan in the planner. An unknown id rejects with `Unknown plan "x".`. When the open plan has unsaved changes, the app asks the user first. It rejects with `The user kept the unsaved changes.` when the user says no. |
| `save(): Promise<string>` | write | Saves the planner like the Save button and resolves to the plan id. It stores a new plan when none is open. It rejects with `The route is empty.` when the route has no points. |
| `delete(id: string): Promise<void>` | write | Deletes a saved plan. The app always asks the user first. It rejects with `The user did not delete the plan.` when the user says no. An unknown id rejects with `Unknown plan "x".`. The route of a deleted open plan stays in the planner as a draft. |

## Types

### RoutePoint

A point of a planned route.

| Field | Type | Description |
| --- | --- | --- |
| `lat` | `number` | Latitude in degrees, -90 to 90. |
| `lon` | `number` | Longitude in degrees, -180 to 180. |
| `walk?` | `boolean` | True when the leg that ends at this point is walked. Absent on a flown leg. The first point never has it. When you pass a route in, a point without `walk` keeps the flag of a leg with the same start and end, and a new leg is flown. Pass `false` to make a leg flown. |

### SavedPlanInfo

A saved planner plan. A frozen copy.

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | Plan id. |
| `name` | `string` | Name of the plan. |
| `points` | `readonly Readonly<RoutePoint>[]` | The route. |
| `speed` | `number` | Planned speed in km/h. |
| `league` | `string` | Id of the XC scoring league. |
| `glide` | `Readonly<{ altitude: number; ld: number; airspeed: number; windSpeed: number; windFrom: number; margin: number; }>` | The glide inputs of the plan in SI units. Altitude and margin are in metres, airspeed and wind speed in m/s, `ld` is the glide ratio and `windFrom` is the direction the wind blows from, in degrees. |
| `start` | `Readonly<{ lat: number; lon: number }> \| null` | The reach start point of the glide panel. Null when there is none. |
| `note` | `string` | Free text note. |
| `date` | `string` | Planned flight date, ISO 8601 (YYYY-MM-DD). Empty when not set. |
| `createdAt` | `number` | Time of creation in epoch milliseconds. |
| `updatedAt` | `number` | Time of the last change in epoch milliseconds. |

### PlanInput

The values of a new or changed saved plan.

| Field | Type | Description |
| --- | --- | --- |
| `name` | `string` | Name of the plan, at most 200 characters. An empty name on `create` becomes "Plan YYYY-MM-DD" with the date of today. |
| `points` | `readonly RoutePoint[]` | The route, at most 100 points. Each point needs a finite `lat` in [-90, 90] and a finite `lon` in [-180, 180]. |
| `speed?` | `number` | Planned speed in km/h. Must be finite and more than 0. The default is the current planner speed. |
| `note?` | `string` | Free text note. The default is empty. |
| `date?` | `string` | Planned flight date as `YYYY-MM-DD`, or an empty string for none. The default is empty. |
