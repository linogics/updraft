# updraft/flight-analysis@1

Service `updraft/flight-analysis@1`. The studio provides it while it is open. The planner does not.
Lookups use the flight id. An unknown id returns null. The results are objects of the studio. They are read only.

## Events

Subscribe with `on(event: AnalysisEvent, fn: () => void): () => void`.

| Event | When it fires |
| --- | --- |
| `changed` | Flights changed or ground heights arrived. Stats and transitions may therefore differ. |

## Members

Methods marked `write` change state, the others only read.

| Member | Access | Description |
| --- | --- | --- |
| `stats(id: string): FlightStats \| null` | read | Duration, distances, altitudes, max climb and sink, glide ratio and phase shares of the flight. |
| `efficiency(id: string): FlightEfficiency \| null` | read | Time per phase, average climb against the best climb, and glide against overall speed. The best climb is the best average climb of any thermal of all loaded flights. Thermals are the ones that pass the thermal filter. |
| `transitions(id: string, ref: AltRef): TransitionSummary \| null` | read | Summary of the glides between climbs, with altitudes in `'msl'` or `'agl'`. AGL values are null until the ground heights load. Hold `ctx.need('ground')` while you ask for them. |

## Types

### AltRef

The altitude reference for transition altitudes.

```ts
type AltRef = 'msl' | 'agl';
```

### FlightStats

Statistics of one flight. All values are SI.

| Field | Type | Description |
| --- | --- | --- |
| `duration` | `number` | Seconds. |
| `trackLength` | `number` | Metres along the track. |
| `straightDistance` | `number` | Metres, in a straight line from takeoff to landing. |
| `maxDistanceFromTakeoff` | `number` | Metres, the furthest point from takeoff. |
| `maxAlt` | `number` | Highest altitude in metres. |
| `minAlt` | `number` | Lowest altitude in metres. |
| `takeoffAlt` | `number` | Altitude at takeoff in metres. |
| `landingAlt` | `number` | Altitude at landing in metres. |
| `maxClimb` | `number` | Best climb rate in m/s. |
| `maxSink` | `number` | Worst sink rate in m/s, a negative number. |
| `phaseShare` | `Record<'thermalling' \| 'gliding' \| 'searching', number>` | Share of time per phase, 0..1. |
| `glideRatio` | `number \| null` | Average glide ratio over gliding phases, null if none. |

### TransitionSummary

Transition altitudes: where the pilot left a climb and where the pilot found the next one. Glides only.

| Field | Type | Description |
| --- | --- | --- |
| `count` | `number` | Number of glides. |
| `avgStartAlt` | `number \| null` | Average altitude where the glides started, in metres. Null when there is none. |
| `avgEndAlt` | `number \| null` | Average altitude where the glides ended, in metres. Null when there is none. |
| `lowestArrival` | `number \| null` | Lowest altitude where a glide ended, in metres. Null when there is none. |
| `avgGlideRatio` | `number \| null` | Average glide ratio of the glides. Null when there is none. |
| `avgSpeed` | `number \| null` | m/s. |

### FlightEfficiency

How efficiently one flight used its time and the thermals of the day. All values are SI.

| Field | Type | Description |
| --- | --- | --- |
| `phaseTime` | `Record<'thermalling' \| 'gliding' \| 'searching', number>` | Seconds per phase. |
| `avgClimb` | `number \| null` | Average climb in m/s over the thermals, weighted by time. Null without thermal time. |
| `bestClimb` | `number \| null` | The best average climb in m/s of any thermal of the loaded flights. Null if there is none. |
| `climbEfficiency` | `number \| null` | `avgClimb` as a share of `bestClimb`, 0..1. Null if either is missing. |
| `glideSpeed` | `number \| null` | Ground speed in m/s over the gliding phases. Null if there are none. |
| `overallSpeed` | `number \| null` | Track length divided by duration in m/s. Null for a zero duration. |
| `timeLost` | `number` | Seconds spent thermalling and searching. |
