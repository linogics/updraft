# updraft/glide@1

Service `updraft/glide@1`. The glide settings of the planner. The planner provides it while it is open.

## Events

Subscribe with `on(event: GlideEvent, fn: () => void): () => void`.

| Event | When it fires |
| --- | --- |
| `change` | The inputs or the chosen glider changed. |

## Members

Methods marked `write` change state, the others only read.

| Member | Access | Description |
| --- | --- | --- |
| `inputs(): Readonly<GlideInputs>` | read | The same frozen object until the inputs change. |
| `ratio(track: number): number` | read | Metres over the ground per metre of height on a track in degrees (0 is north), with the wind and, when the user picked a glider, its polar. 0 when the track cannot be flown. |

## Types

### GlideInputs

Glider and air of the Glide panel. SI units.

| Field | Type | Description |
| --- | --- | --- |
| `altitude` | `number` | Start height in m MSL. |
| `ld` | `number` | Still air glide ratio. |
| `airspeed` | `number` | Trim airspeed in m/s. |
| `windSpeed` | `number` | Wind speed in m/s. |
| `windFrom` | `number` | Direction the wind blows from, degrees. |
| `margin` | `number` | Height to keep above the ground in m. |
