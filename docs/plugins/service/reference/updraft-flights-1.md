# updraft/flights@1

Service `updraft/flights@1`. The logbook that this browser stores. The app provides it on every page.
Listings carry no track points. Read them with `track`.

## Events

Subscribe with `on(event: FlightsEvent, fn: () => void): () => void`.

| Event | When it fires |
| --- | --- |
| `changed` | The logbook changed. A flight or manual entry was saved, edited, deleted, imported or restored, or a sync pulled changes. It also fires for other local writes that sync, such as camera paths. |

## Members

Methods marked `write` change state, the others only read.

| Member | Access | Description |
| --- | --- | --- |
| `list(): Promise<readonly FlightSummary[]>` | read | All entries, manual ones included, newest first. |
| `get(id: string): Promise<FlightSummary \| null>` | read | One entry by id, or null when there is none. |
| `track(id: string): Promise<readonly Fix[] \| null>` | read | The track points of a flight, sorted by time. The app downloads them from the server when this device has none yet. The result is null for a manual entry, for an unknown id, or when the download fails. |
| `save(flight: Flight): Promise<string>` | write | Stores a flight, or replaces the one with the same id. Resolves to the flight id. Rejects when the flight has no fixes. With a server, the write goes to the server first. It rejects with "The server cannot be reached. Nothing was changed." while offline, and with "Changed on another device. The latest version is loaded, apply your change again." when another device changed the item first. |
| `saveManual(entry: ManualEntry): Promise<string>` | write | Stores a manual entry, or replaces the one with the same `id`. Resolves to the entry id. With a server, the write goes to the server first. It rejects with "The server cannot be reached. Nothing was changed." while offline, and with "Changed on another device. The latest version is loaded, apply your change again." when another device changed the item first. |
| `updateMeta(id: string, patch: MetaPatch): Promise<void>` | write | Changes the pilot, glider, site or notes of an entry. An unknown id does nothing. With a server, the write goes to the server first. It rejects with "The server cannot be reached. Nothing was changed." while offline, and with "Changed on another device. The latest version is loaded, apply your change again." when another device changed the item first. |
| `delete(id: string): Promise<void>` | write | Deletes a flight or manual entry with its cached scores. An unknown id does nothing. With a server, the write goes to the server first. It rejects with "The server cannot be reached. Nothing was changed." while offline, and with "Changed on another device. The latest version is loaded, apply your change again." when another device changed the item first. |

## Types

### Fix

One track point.

| Field | Type | Description |
| --- | --- | --- |
| `t` | `number` | Unix epoch milliseconds (UTC). |
| `lat` | `number` | Latitude in degrees. |
| `lon` | `number` | Longitude in degrees. |
| `alt` | `number` | Altitude in metres as recorded, GPS or pressure altitude. |

### Flight

A parsed flight with its track.

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | Flight id. |
| `sourceName` | `string` | Name of the file or source the flight came from. |
| `pilot` | `string` | Pilot name. |
| `glider` | `string \| null` | Glider, if known. |
| `site` | `string \| null` | Launch site, if known. |
| `date` | `string` | Flight date, ISO 8601 (YYYY-MM-DD). |
| `notes?` | `string` | Free text notes. |
| `clubs?` | `string[]` | Ids of the clubs of the server this flight is shared with. |
| `fixes` | `Fix[]` | Track points sorted by time. Not empty. |

### FlightSummary

A logbook entry without its track, for listings.

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | Flight id. |
| `sourceName` | `string` | Name of the file or source the flight came from. Empty for a manual entry. |
| `pilot` | `string` | Pilot name. |
| `glider` | `string \| null` | Glider, if known. |
| `site` | `string \| null` | Launch site, if known. |
| `date` | `string` | Flight date, ISO 8601 (YYYY-MM-DD). |
| `fixCount` | `number` | Number of track points, 0 for a manual entry. |
| `startTime` | `number` | Time of the first fix in epoch ms. For a manual entry, noon of the date. |
| `endTime` | `number` | Time of the last fix in epoch ms. |
| `notes?` | `string` | Free text notes. |
| `maxAlt?` | `number` | Highest fix altitude in metres. |
| `trackKm?` | `number` | Track length in km. |
| `hasTrack` | `boolean` | False for an entry that the user logged by hand. A flight from another device has `hasTrack` true before the app downloads its track. |
| `manual?` | `true` | Logged by hand, with no stored track. It is the same as `hasTrack` false. |
| `clubs?` | `string[]` | Ids of the clubs of the server this entry is shared with. |
| `allowOriginal?` | `boolean` | Club members may download the original file. Off when missing. |
| `visibility?` | `'public'` | `public` lists the flight for everyone on a server with the discover feature. Private when missing. |
| `tags?` | `string[]` | Free labels of the entry, at most 32 characters each. |

### ManualEntry

A flight logged by hand, without a track.

| Field | Type | Description |
| --- | --- | --- |
| `id?` | `string` | An existing id replaces that entry. Omit it for a new entry. |
| `date` | `string` | Flight date, ISO 8601 (YYYY-MM-DD). |
| `pilot` | `string` | Pilot name. |
| `glider` | `string \| null` | Glider, if known. |
| `site` | `string \| null` | Launch site, if known. |
| `durationMin` | `number` | Airtime in minutes. |
| `notes` | `string` | Free text notes. |

### MetaPatch

The fields of a logbook entry that can be changed. A field that is left out stays as it is.

| Field | Type | Description |
| --- | --- | --- |
| `date?` | `string` | Flight date, ISO 8601 (YYYY-MM-DD). A value that is not a date is ignored. |
| `pilot?` | `string` | Pilot name. |
| `glider?` | `string \| null` | Glider, null clears it. |
| `site?` | `string \| null` | Launch site, null clears it. |
| `notes?` | `string` | Free text notes. |
| `clubs?` | `string[]` | Ids of the clubs to share the entry with. An empty list stops sharing. |
| `allowOriginal?` | `boolean` | Lets club members download the original file. |
| `visibility?` | `'private' \| 'public'` | `public` lists the entry for everyone on a server with the discover feature, `private` removes it again. |
| `tags?` | `string[]` | Free labels, trimmed to 32 characters. Empty labels and case-insensitive duplicates are dropped. An empty list removes the labels. |
