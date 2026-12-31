# Server spec

You can write your own server in any language. If the server follows this spec, the app works with it as is.

## Files

- The `.proto` files in `proto/updraft/v1alpha1` are the source of truth. The comments in them hold every rule.
- Read the global rules at the top of `meta.proto` first.
- `src/lib/sync/gen` holds the TypeScript code generated from them. Run `npm run proto` after you change a proto file. CI fails when the generated files differ.

## Protocol

The server speaks [Connect](https://connectrpc.com/docs/protocol/) over HTTP. A call is a `POST` to `<server>/updraft.v1alpha1.<Service>/<Method>`. The app uses the binary format. A server may offer JSON too. Streams (`ListChanges`, `ListClubFlights`) send one page per message and end when the client is caught up.

OAuth sign in is the only part that is plain HTTP, `GET /auth/redirect/{provider}` and `GET /auth/callback`. A browser redirect cannot be an RPC.

## Capabilities

The client calls `MetaService.GetCapabilities` first and uses only what the server announces. The `features` list says which optional parts exist, such as clubs. An RPC of a feature that is not announced answers `UNIMPLEMENTED`. A server needs to offer at least one way to sign in.

## Errors

| Code                 | Meaning                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------- |
| `UNAUTHENTICATED`    | No token, a bad token, or a wrong password.                                                   |
| `PERMISSION_DENIED`  | The role of the pilot may not do the call.                                                    |
| `NOT_FOUND`          | Unknown item, flight or file. Also a club the pilot is not a member of.                       |
| `ALREADY_EXISTS`     | A create found the item, or a file was uploaded twice. An item write carries the current `Item`. |
| `FAILED_PRECONDITION`| A stale version. It carries the current `Item`. Also a club owner who leaves the club or deletes the account, with an `ErrorInfo` of reason `CLUB_OWNER`, and a join to a full club, with the reason `CLUB_FULL`, `JoinClub`, a new comment, an edit of a comment, a new kudos, `ShareRoute` and `CreateClubTask` on a read-only club with the reason `CLUB_READ_ONLY` (`PutItem` is never refused for it: the server keeps the item, adds no new share with that club and still updates and removes the shares that exist, and removing a kudos, deleting a comment, a club route or a club task, leaving and `UpdateMembershipSettings` work), a design write without a club with the reason `NOT_A_CLUB_MEMBER`, and a stale design revision with the reason `REVISION_CONFLICT`. |
| `INVALID_ARGUMENT`   | A bad page size, id, role or a file over the limit. A cursor the server cannot serve carries an `ErrorInfo` with the reason `CURSOR_EXPIRED`, a refused email domain at sign up one with `EMAIL_DOMAIN`. |
| `RESOURCE_EXHAUSTED` | A rate limit (`RetryInfo` detail) or an account limit (`QuotaFailure` detail).                |
| `UNIMPLEMENTED`      | The feature is not offered.                                                                   |

## Notes

- `COLLECTION_PREFS` holds one item per account, with the id `account`. Any other id answers `INVALID_ARGUMENT`.
- `User.name` is only the name the pilot set. A server never derives it from the email. It is empty when not set.
- `ExportAccount` streams the app backup file. The mapping from items to the file is in `account.proto`. A restore of the joined chunks works in the app as is.
- A server never hands out a version or cursor twice, also not after a restore from a backup. One way is to number from the clock: the next number is `max(last + 1, now in microseconds)`. The kit does this. A host clock that jumps ahead once keeps the numbers ahead until real time catches up, which is harmless.
- A cursor the server cannot serve answers `INVALID_ARGUMENT` with an `ErrorInfo` of reason `CURSOR_EXPIRED` and domain `updraft`. That is a bad cursor, one the server never handed out, or one older than the deletes it still keeps. The app then pulls again from the start and drops each item it got from the server that the full pull does not list and that it did not change meanwhile. So a server may purge old tombstones.
- `AuthService.SignOut` ends the session when the server can. A server with stateless tokens may only check the token.
- Club routes (`FEATURE_CLUB_ROUTES`, `ClubRouteService`) work like this:
  - It needs `FEATURE_CLUBS`. Every member shares planner routes, and every member sees them, newest first. A call on a club the pilot is not a member of answers `NOT_FOUND`.
  - `ShareRoute` takes a UUID that the client makes. An id is unique in its club and free again after a delete. The same id in another club is another route. A repeat by the author with the same name and data changes nothing. Any other call with a used id answers `ALREADY_EXISTS`.
  - The name has 1 to 100 Unicode code points. `data` is one JSON object of at most 64 KiB with `points`, `task`, `speed` and `league`, see `ClubRoute.data`. The server checks only the size and that it is an object, and returns the bytes as sent.
  - A route shows at most once over the pages of the list, and none is skipped when routes come or go between two pages. The server picks a stable order for routes of equal time. A limit of routes per club answers `RESOURCE_EXHAUSTED` with a `QuotaFailure`.
  - The author, admins and the owner delete a route. The routes of a member go when the member leaves, is removed or deletes the account.
  - `author` is absent when the caller may not see that member. The route still shows.
  - The app treats `data` as input from another pilot. It checks it like a stored plan and marks a broken route.
  - The kit does not implement the service. The contract suite checks the group only when the server announces the feature.
- Club tasks (`FEATURE_CLUB_TASKS`, `ClubTaskService`) work like this:
  - It needs `FEATURE_CLUBS`. Every member lists the tasks, latest first day first, and reads the results. Only admins and the owner create and delete tasks. A call on a club the pilot is not a member of answers `NOT_FOUND`. Admins create tasks from shared routes, so a server that offers `FEATURE_CLUB_TASKS` should offer `FEATURE_CLUB_ROUTES` too.
  - `CreateClubTask` takes a client UUID with the repeat and `ALREADY_EXISTS` rules of `ShareRoute`, a name of 1 to 100 code points, `data` as `ClubRoute.data`, and `first_day` and `last_day` as `YYYY-MM-DD`. Both days count, and a task lasts at most 31 days. Bad values answer `INVALID_ARGUMENT`. A limit of tasks per club answers `RESOURCE_EXHAUSTED` with a `QuotaFailure`. There is no update call.
  - The task keeps its copy of the route when the route or its creator goes. `DeleteClubTask` changes nothing for an unknown id and works in a read-only club.
  - `GetClubTaskResults` ranks the best flight of each pilot among the shared flights whose `date` is within the days. The server scores the stored fixes with `scoreClubTaskFlight` and `rankClubTask` of `packages/analysis/src/club/task.ts`, never the summary of the client. An unknown task answers `NOT_FOUND`.
  - Pilots in goal come first by time, the others by distance. Pilots who did not start are left out. Equal results share a rank, in the order of the pilot id. A pilot the caller may not see is left out, and ranks are counted over the pilots the caller gets.
  - Scores may come later than the share. A flight that leaves the club leaves the results.
  - The app treats `data` and the results as input from others and checks them.
  - The kit does not implement the service. The contract suite checks the group only when the server announces the feature.
- League, fly days and badges (`FEATURE_LEAGUE`, `FEATURE_FLY_DAYS`, `FEATURE_BADGES`) are scored by the server from the stored fixes, never from the summary a client sent. The rules are in `packages/analysis/src/club/league.ts`. A server in Node can use the package as is, it loads without a bundler.
- Club administration is not part of the spec. `ClubService` has only the member side: list clubs, read an invite, join, leave, list members, list tags and update the settings of the own membership. `Club.settings` carries them: who sees the pilot in the club and whether the app pre-selects the club when sharing. A server that stores no settings leaves the field unset and may answer `UNIMPLEMENTED` to `UpdateMembershipSettings`. Creating and deleting clubs, invites, applications, roles, members, ownership and tags is up to the server. A hosted server like updrafthq has its own admin site. The kit manages clubs with its `club` CLI commands: `create`, `list`, `invite`, `invites`, `revoke`, `members`, `add`, `role`, `remove`, `owner` and `delete`, see [self-hosting.md](../self-hosting.md).
- Server rendering (`FEATURE_RENDER`) works like this:
  - There is no RPC. It needs `web_url`. The video dialog of the studio shows **Render on the server** when the pilot is signed in and a flight of the studio is synced. It opens `{web_url}/render` in a new tab.
  - The fragment holds a query with `scene`, `in`, `out`, `w`, `h`, `fps`, `seconds` and `cam`, see the comment of `FEATURE_RENDER` in `meta.proto`. `scene` names only synced flights of the pilot. Every key can be missing. `in` and `out` are only there when the pilot set a mark. Music is not included.
  - The page of the server can use the `/render` page of the app in a browser it controls. That page waits for `document.documentElement.dataset.render` to be `ready`, then offers `window.updraftRender(job)`. It renders one job per page load, needs no account, keeps nothing in the browser, downloads the file and resolves with `{ name, type, size }`. It calls `window.updraftRenderProgress(done, total)` after every frame when that function exists. The fields of the job are in `src/lib/export/renderJob.ts`.
  - The kit does not implement it.
- Public flights and scenes (`FEATURE_DISCOVER`, `DiscoverService`) work like this:
  - A flight is public when its item data has `"visibility":"public"`. The app writes it from the visibility control in the logbook. A missing or other value means private. The app also writes the `club` summary of the flight, and the server lists that summary.
  - `SearchFlights`, `GetPublicFixes`, `GetStats`, `GetScene` and `ListScenes` need no session. The app calls them without a token, also for a scene link that names another server.
  - A `PublicFlight` has its own opaque id. It is not the id of the item. The app finds the public id of one of its own flights with a search over the box of the track, and takes the flight whose `takeoff_time` lies inside the track times.
  - The app does not trust a scene. It decodes `data` with the same checks as a URL, drops what it does not know and accepts only a JSON object. The scene `data` of the app is `{ "v": 1, "query": "<studio URL query>", "camera": <camera keys>, "pilots": { "<public id>": { "pilot", "glider", "site" } } }`. The names are in the scene because there is no call that reads one public flight.
  - The app keeps the scenes it published in the browser, so it can offer **Unpublish** later. A server never needs to list the scenes of one pilot.
  - The kit does not implement `DiscoverService`. The contract suite checks the group only when the server announces the feature, and the app tests use a fake in front of the kit.
- Live tracking (`FEATURE_LIVE`, `LiveService`) works like this:
  - Every call needs a session. The server polls the tracker feeds, so the app needs no vendor access.
  - The password of an inReach feed goes in `AddTracker` only. The server stores it encrypted and returns only `has_password`. Over plain `http` the password crosses the network in clear text, so a server for inReach feeds with a password should use `https`. The app clears it from its state after the call and never logs it.
  - `ListLive` returns the trackers of the pilot and the trackers shared with the clubs of the pilot. `LivePilot.trail` is newest first, the app reverses it to draw a line. The app also fades a pilot whose last fix is older than 30 minutes, so it stays correct between two refreshes.
  - The app calls `ListLive` every 30 seconds while the tab is visible.
  - `GetTrail` serves only the owner. The app asks for the 24 hours before the last fix and builds a logbook flight from the last part of the points. It drops points that are not finite, sorts them, keeps one point per time and cuts the trail at a gap of more than 30 minutes. A point with `alt` 0 takes the last known altitude, and a trail with no altitude is not saved. A stored flight with the same first fix time counts as saved already.
  - A `LivePoint` with `alt` 0 or `vario` 0 has no value for it. A negative `speed` has none either.
  - The kit does not implement `LiveService`. The contract suite checks the group only when the server announces the feature, and the app tests use a fake in front of the kit.
- Planner data (`FEATURE_PLANNER_DATA`, `PlannerDataService`) works like this:
  - Both calls need no session. The app calls them with the box of the map view.
  - `GetXcZones` returns the zones of a 0.25 degree grid whose center lies in the box, at most 400 and 168 hours each, else `INVALID_ARGUMENT`. The app asks for a box of 4.8 degrees and loads again when the map center leaves the middle half of it.
  - `GetValleyWinds` returns the valley segments with their midpoint in the box, at most 2000, else `INVALID_ARGUMENT`. The app asks for a box of 1.6 degrees. A segment has at least 2 points and 12 `sun_share` values. The line runs down valley, so `rise_m` is 0 or below and up valley is toward the start of the line.
  - The app computes distances and breezes itself, see [features](../features.md#planner-data). The kit does not implement `PlannerDataService`. The contract suite checks the group only when the server announces the feature.
- Path network (`FEATURE_PATH_NETWORK`, `PlannerDataService.GetPathNetwork`) works like this:
  - The call needs no session. It returns the walking paths, summits and takeoffs of every 0.1 degree tile that the box touches, at most 25 tiles, else `INVALID_ARGUMENT`.
  - Leave a tile out when you never prepared it. Send an empty tile when you prepared it and it has no path. The app then knows the difference between no data and no path.
  - Tiles join at nodes with the same id. An edge is in the tile of its start node, and that tile also holds the end node of the edge.
  - The app picks the path and computes the walking time itself, so the speeds of the pilot stay in the browser. It shows the credit of OpenStreetMap on the map.
  - The kit does not implement the call. The contract suite checks the group only when the server announces the feature.
- Community (`FEATURE_COMMUNITY`, `CommunityService`) works like this:
  - It needs `FEATURE_DISCOVER`. Reactions to a public flight in `SocialService` need `FEATURE_SOCIAL` as well. They use `flight_id` in place of `club_id` and `key`.
  - A pilot is known on public flights only after the pilot turned on a profile. `PublicFlight` then has `pilot_id`, `pilot_name` and `site`. Without a profile the flight stays anonymous, it is in search and stats and in no feed and no highlight.
  - `GetProfile`, `UpdateProfile`, the follow calls, `GetFeed` and the block calls need a session. `GetPilot` and `ListHighlights` need none. The app calls them without a token when it is not signed in.
  - The name is trimmed and has 1 to 40 characters, else `INVALID_ARGUMENT`. A pilot follows at most 200 targets, more answers `RESOURCE_EXHAUSTED`. Follow and unfollow are idempotent.
  - `GetFeed` lists the public flights of followed pilots, of members of followed clubs and of followed sites, newest takeoff first. A member whose visibility in the followed club is admins only does not match by the club, unless the caller may see that member. A site matches without case. `ListHighlights` takes an optional takeoff box of at most 2 degrees each way. A bad page token answers `INVALID_ARGUMENT`.
  - `FEATURE_COMMUNITY_CLUB_FLIGHTS` needs `FEATURE_CLUBS` too. With `include_club_flights`, `GetFeed` also lists flights that a followed pilot shared with a club both are in, when the pilot turned on `show_club_flights` and the membership visibility lets the caller see the pilot. Such an item has `club_flight` in place of `flight`, and its counts are on the item. A flight that is public and shared shows once, as the public flight. A club flight is left out when either pilot blocked the other, and a block changes nothing in `FeedService`, `ClubService` and in `SocialService` calls with `club_id`. It also changes nothing about the notifications of a club and their unread count, it hides only the notifications of public flights. A page token belongs to the `include_club_flights` value it was made with. The comment of `GetFeed` in `community.proto` has the full rules.
  - `UpdateProfile` without `show_club_flights` leaves the setting as it is. It is off by default.
  - The app sends the flag and shows the setting only when the server announces the feature.
  - The app shows only the highlight kinds it knows and drops the others. It drops a follow without a target.
  - The kit does not implement `CommunityService`. The contract suite checks the group only when the server announces the feature, and the app tests use a fake in front of the kit.

## Generate stubs

The app uses `npm run proto`, which needs only node. For other languages run:

```sh
npx buf generate --template buf.gen.sdk.yaml
```

It writes stubs for Python, Java, C#, Rust and Kotlin into `sdk/`.

## Testing your server

`src/lib/sync/api/contract.ts` checks a running server through the generated clients. It skips the groups of features the server does not announce. To run it, use this command:

```sh
npm run contract -- --url http://127.0.0.1:8090 --token <t> [--token2 <t>] [--club <id>] [--sso-email <address>]
```

- `--url` is the server address.
- `--token` is the bearer token of an account the test can write to. The test creates only items with ids that start with `contract-` and a random part. It deletes them at the end. The tombstones stay.
- `--token2` is a second account. It enables the isolation tests and the club tests.
- The tests of account delete, usage limits and names sign up throwaway accounts. They are skipped when the server does not offer sign up.
- `--club` is the id of a club that both accounts belong to. The spec has no club admin, so create the club and add both accounts with the admin of your server. For the kit, use `club create` and `club add`. Without it, the test skips the tests of that club.
- `--sso-email` is an address of an organization with its own provider. With `FEATURE_SSO_DISCOVERY`, it enables the test that discovery answers that provider.

The same suite runs in CI against `src/lib/sync/api/memory-server.ts`. This is a small in-memory server that follows the core of the spec. Read it to see a minimal implementation.

## Reference implementation

The kit in `packages/kit` implements the core of this spec, clubs and account export. It runs on Node, and `server/` holds its Docker files. See [self-hosting.md](../self-hosting.md) for its setup.
