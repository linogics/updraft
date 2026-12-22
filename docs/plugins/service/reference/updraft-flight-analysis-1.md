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
| `wind(id: string): FlightWind \| null` | read | Wind from the drift of the thermal circles, with a profile in height bands. All thermals count, not only filtered ones. |
| `circling(id: string): FlightCircling \| null` | read | The turns of every climb, with radius, bank, direction, climb and centring, plus a left against right summary. |
| `safety(id: string): SafetyMargins \| null` | read | Lowest point, low saves, lee side time and strongest wind. Null until the ground heights load. Hold `ctx.need('ground')` while you ask for it. |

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
| `skippedLift` | `number \| null` | Average climb in m/s of the best lift that a straight glide passed without circling. Null if there is none. Lift counts from 1 m/s for 15 seconds or more, not within 30 seconds of circling, and only where the track was at least 20 m higher before, so that a launch does not count. |
| `glideSpeed` | `number \| null` | Ground speed in m/s over the gliding phases. Null if there are none. |
| `overallSpeed` | `number \| null` | Track length divided by duration in m/s. Null for a zero duration. |
| `timeLost` | `number` | Seconds spent thermalling and searching. |

### WindSample

Wind from the drift of one thermal circle.

| Field | Type | Description |
| --- | --- | --- |
| `t` | `number` | Middle of the circle, in ms on the studio clock. |
| `alt` | `number` | Average altitude of the circle in metres. |
| `speed` | `number` | m/s. |
| `direction` | `number` | Degrees 0..360 that the wind comes from. 270 is a west wind. |
| `quality` | `number` | How well the circle fits, 0..1. The app drops circles below 0.8. |

### WindBand

The median wind of the samples in one height band.

| Field | Type | Description |
| --- | --- | --- |
| `alt` | `number` | Lower edge of the band in metres. |
| `speed` | `number` | m/s. |
| `direction` | `number` | Degrees 0..360 that the wind comes from. |
| `count` | `number` | Number of samples in the band. |

### FlightWind

Wind of a flight, estimated from the drift of its thermal circles. The values come from GPS only.

| Field | Type | Description |
| --- | --- | --- |
| `samples` | `WindSample[]` | One sample per clean thermal circle, in time order. |
| `profile` | `WindBand[]` | Bands of 250 m that have at least one sample, lowest first. |
| `average` | `{ speed: number; direction: number } \| null` | The median wind of all samples. Null without samples. |

### CircleStat

One full turn of a climb.

| Field | Type | Description |
| --- | --- | --- |
| `start` | `number` | Index of the first fix of the turn. |
| `end` | `number` | Index of the last fix of the turn. It is also the first fix of the next turn. |
| `duration` | `number` | Seconds. |
| `direction` | `'left' \| 'right'` | The turn direction. |
| `climb` | `number` | Average climb in m/s. |
| `airspeed` | `number \| null` | Airspeed in m/s from the circle fit. Null when the turn gave no clean fit. |
| `radius` | `number \| null` | Radius in metres, from the airspeed and the duration. Null without an airspeed. |
| `bank` | `number \| null` | Bank angle in degrees, from the airspeed and the duration. Null without an airspeed. |
| `centring` | `number \| null` | How far the centre moved toward the strongest lift of the turn before, with the wind drift taken out. -1..1, 1 is a full move onto it. Null for the first turn of a climb. |

### FlightCircling

The turns of every climb of a flight, and a summary of left against right turns.

| Field | Type | Description |
| --- | --- | --- |
| `thermals` | `{ /** Index of the first fix of the climb. */ start: number; /** Index of the last fix of the climb. */ end: number; /** The full turns of the climb, in time order. A part turn at the end is left out. */ circles: CircleStat[]; }[]` | The turns of each climb. All climbs count, not only the ones that pass the thermal filter. |
| `summary` | `{ /** Share of the turning time in left turns, 0..1. */ leftShare: number; /** Share of the turning time in right turns, 0..1. */ rightShare: number; /** Average climb in m/s of the left turns, weighted by time. Null without left turns. */ leftClimb: number \| null; /** Average climb in m/s of the right turns, weighted by time. Null without right turns. */ rightClimb: number \| null; /** Average bank angle in degrees. Null without a clean fit. */ avgBank: number \| null; /** Average radius in metres. Null without a clean fit. */ avgRadius: number \| null; }` | Left against right turns over all climbs. |

### SafetyMargins

Safety figures of a flight. The values come from GPS only and are a guide. Times are in ms on the studio clock.

| Field | Type | Description |
| --- | --- | --- |
| `lowest` | `{ /** Metres above ground. */ agl: number; /** When, in ms on the studio clock. */ t: number; } \| null` | Lowest height above ground in flight, without the first and last 3 minutes. Null for a short flight. |
| `lowSaves` | `{ /** Start of the climb, in ms on the studio clock. */ t: number; /** Metres above ground at the start of the climb. */ startAgl: number; /** Metres gained in the climb. */ gain: number; }[]` | Climbs that started below 300 m above ground and gained more than 300 m. |
| `leeTime` | `number \| null` | Seconds below 300 m above ground over a slope of at least 15 degrees that faces downwind, with at least 2 m/s of wind. Null without a wind estimate or slope data. |
| `strongestWind` | `{ /** m/s. */ speed: number; /** Degrees 0..360 that the wind comes from. */ direction: number; /** Middle of the circle, in ms on the studio clock. */ t: number; } \| null` | The strongest wind sample. Null without a wind estimate. |
