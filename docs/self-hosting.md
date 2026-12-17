# Self-hosting

Without a server, your flights stay in your browser. A server is optional. When you connect to a server and sign in, the server is the main copy of your flights, manual entries, camera paths, saved plans and glider profiles. The browser keeps a cache. Every change goes to the server first. If the server cannot be reached, the logbook is read-only.

The app speaks the server spec. It is a set of ConnectRPC services, described in the `.proto` files in `proto/updraft/v1alpha1/`. The package `packages/kit` in this repository is a server for this spec. It is a small Node program with SQLite inside. The folder `server/` holds the Docker files to run it. The kit implements the core of the spec: password sign in, sync, track files, clubs, account export and, when you turn it on, the league, fly days and badges. Every other feature answers `UNIMPLEMENTED`. To write a server in another language, read the [server guide](server/README.md).

This page is for the admin who runs the server. Users connect from the Sync section of the logbook, see [Point the app at the server](#point-the-app-at-the-server).

## How it works

### The parts

The browser app is a static site. It calls the sync API over HTTPS. A reverse proxy receives these calls and sends them to the kit on `localhost:8090`. The kit serves the Connect services at `/updraft.v1alpha1.<Service>/<Method>`. It keeps its data in the `data` volume: one SQLite database that holds the items and the track files.

![Deployment: the browser app reaches the kit on Node through a reverse proxy. The kit stores its data in the data volume. The admin runs CLI commands inside the kit container.](diagrams/deploy-topology.svg)

<details>
<summary>Text version</summary>

1. The browser app is a static site. It can read an optional `/config.json` that presets the server address.
2. The app sends sync calls over HTTPS to a reverse proxy (Caddy or nginx). The proxy sets `X-Forwarded-For`.
3. The proxy sends the calls over plain HTTP to the server on port 8090. The proxy must not buffer responses, so streams reach the app message by message.
4. The kit runs on Node 24 and serves the Connect services. It creates its SQLite database at the first start.
5. The kit stores the SQLite database, with the track files inside, in the `data` volume.
6. The admin manages the pilots and clubs with CLI commands inside the kit container.

</details>

### A sync session

The app asks the server what it can do. Then the user signs in and the app gets a session token. If the device and the server both hold data, the app asks the user which copy to keep. For each collection, the app downloads the changes since its last cursor. Every change of the user goes to the server first. If another device changed the same item, the server answers `FAILED_PRECONDITION` with the current item. The app puts that item in its cache and asks the user to apply the change again. Track files and club feeds have their own calls.

![Sequence of a sync session between the app and the server: capabilities, sign in, catch up, write, a conflict reloads the item, track upload, clubs.](diagrams/sync-session.svg)

<details>
<summary>Text version</summary>

1. The app calls `MetaService.GetCapabilities`. The server answers with its sign in methods, limits and features.
2. The user signs in with a password. The server answers with a session token.
3. For each collection, the app calls `SyncService.ListChanges` with its last cursor. The server streams one page per message and ends when the app is caught up.
4. The app calls `SyncService.PutItem` with the condition `create`, or with the version it knows.
5. If the server answers `FAILED_PRECONDITION`, the app puts the current item from the error detail in its cache. It does not send the write again. The user applies the change again.
6. For a flight with a track, the app calls `PutOriginal` and `PutFixes`.
7. With clubs on, the app calls `ClubService.ListClubs` and `FeedService.ListClubFlights`.

</details>

The calls are described in the comments of the `.proto` files.

### What stays on the device

The table shows which data goes to your server and which data stays on the device.

![Data on the device and on the server. Flights, camera paths and saved plans sync. Preferences and API keys stay on the device. Shared flights go to a club feed. All other data stays on the device.](diagrams/local-vs-server.svg)

<details>
<summary>Text version</summary>

| Data                                                                                          | Where it lives                      | Goes to the server                                         |
| --------------------------------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------- |
| Flight metadata, including manual entries, club list and club summary                         | IndexedDB `summaries`               | Yes                                                        |
| Track as original file and as parsed fixes (`track.json`)                                     | IndexedDB `originals` and `tracks`  | Yes                                                        |
| Camera paths                                                                                  | IndexedDB `cameraPaths`             | Yes                                                        |
| Saved plans of the planner                                                                    | IndexedDB `routes`                  | Yes                                                        |
| Glider profiles                                                                               | IndexedDB `gliders`                 | Yes                                                        |
| 3D glider designs of the pilot and club mates, cached for offline use | IndexedDB `designs` | No, read only from the server |
| Preferences `units`, `thermalPrefs`, `airspacePrefs`, `thermalOverlayPrefs`, `xcLeague`, `xcEnabled`, `altRef`, `updraft.glide`, `cesiumIonToken`, `openaipKey` | localStorage                        | No, by design. A backup includes them. |
| Summary and track of a flight that the pilot shares with a club                               | IndexedDB                           | Only on request. Club members can read it, not change it.  |
| Studio layout, logbook and planner panel layouts, planner sidebar, language                   | localStorage                        | No, by design                                              |
| Installed plugin list and plugin grants                                                       | localStorage                        | No, by design. A plugin runs with full trust, so a server write must not install code. |
| Plugin code                                                                                   | Cache API                           | No, by design                                              |
| Sync config and session token                                                                 | localStorage                        | No, by design                                              |
| Planner route                                                                                 | In the page URL only                | No. This is a known gap, see issue #193.                   |
| `xcScores` and `badgeStats`                                                                   | IndexedDB                           | No. The app recomputes them.                               |

</details>

## Set up

1. Start the server: `docker compose -f server/compose.yaml up -d --build`. The image builds from the repository root. Caddy listens on `localhost:8090` and forwards to the kit. The data lives in the `data` volume.
2. Add a pilot: `docker compose -f server/compose.yaml exec -e UPDRAFT_PASSWORD='a-long-password' kit node packages/kit/src/main.ts user add you@example.com 'Your Name'`. The password needs at least 8 characters.
3. Restart the server: `docker compose -f server/compose.yaml restart kit`. The running server keeps its data in memory, so it reads the new user after a restart.

Public sign up is off. The app has no sign up form, the web site of the server takes sign ups. To allow it, start the server with `UPDRAFT_SIGNUP=true`, see [Environment variables](#environment-variables). Only password sign in exists. There is no OAuth and no admin dashboard.

For a quick local test, start with `UPDRAFT_SEED=true`. An empty server then gets two pilots, `pilot-a@test.local` and `pilot-b@test.local`, both with the password `secret-pass-1`. Do not use this on a public server.

To run without Docker, use Node 24 and install the dependencies of the kit: `npm ci --omit=dev --workspace packages/kit`. Then run `node packages/kit/src/main.ts serve`.

### Manage pilots and clubs

Run these commands inside the kit container, or with `node packages/kit/src/main.ts` on the host. They use the same data directory as the server.

| Command                      | Effect                                                                                           |
| ---------------------------- | ------------------------------------------------------------------------------------------------ |
| `user add <email> [name]`    | Creates a pilot. The password comes from the environment variable `UPDRAFT_PASSWORD`.            |
| `user reset <email>`         | Sets a new password from `UPDRAFT_PASSWORD` and ends all sessions of the pilot.                  |
| `user list`                  | Prints the id, email and name of all pilots.                                                     |

| `club create <name> --owner <email>` | Creates a club. The owner is an existing pilot.                                          |
| `club list`                  | Prints the id, name and member count of all clubs.                                               |
| `club invite <club> [--days 1\|7\|30]` | Makes an invite link token, valid for 7 days by default. The pilot opens it in the app to join. |
| `club invites <club>`        | Lists the open invites with their id and expiry.                                                 |
| `club revoke <club> <invite>` | Revokes an invite by its id.                                                                    |
| `club members <club>`        | Lists the members with their roles.                                                              |
| `club add <club> <email> [--role member\|admin]` | Adds a pilot without an invite.                                             |
| `club role <club> <email> <role>` | Sets the role `member` or `admin`.                                                          |
| `club remove <club> <email>` | Removes a member. Their flights show as deleted in the club feed.                                |
| `club owner <club> <email>`  | Makes a member the owner. The old owner becomes admin.                                           |
| `club delete <club>`         | Deletes the club with its invites and feed entries.                                              |

`<club>` is the club id or its unique name. A club has one owner, and the owner cannot be removed or get a new role until the club is transferred. The running server sees the change at once. A command without `UPDRAFT_PASSWORD` fails with a message. An unknown command prints the usage and exits with code 1.

## Environment variables

| Variable                      | Effect                                                                                                                                  |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `UPDRAFT_SIGNUP`              | `true` lets anyone create an account through `AuthService.SignUp`. The default is off.                                                  |
| `UPDRAFT_SEED`                | `true` creates the test pilots `pilot-a@test.local` and `pilot-b@test.local` (password `secret-pass-1`) when there are no users. For local tests only. |
| `UPDRAFT_DATA`                | The folder of the database `updraft.db`. The default is `./data`. The image sets `/data`.                                               |
| `UPDRAFT_PORT`                | The port of the server. The default is 8090.                                                                                            |
| `UPDRAFT_TRUST_PROXY`         | `true` makes the sign in rate limit read the last `X-Forwarded-For` entry. Set it only behind a proxy that sets the header. The default is off, the limit then uses the socket address. |
| `UPDRAFT_PASSWORD`            | The password for the CLI commands `user add` and `user reset`. The server does not read it.                                             |

With Docker Compose, put the variables in the shell or in a `.env` file next to `server/compose.yaml`. Then restart the server:

```sh
UPDRAFT_SIGNUP=true docker compose -f server/compose.yaml up -d
```

Without Docker, export the variables before you run `node packages/kit/src/main.ts serve`.

## HTTPS and CORS

A page that is served over HTTPS cannot call a plain HTTP server. So put a reverse proxy in front of the server and serve the proxy over HTTPS. The compose file ships a Caddy service for local tests. It listens on `localhost:8090` and forwards to the server.

The proxy must not buffer responses. `SyncService.ListChanges` and `FeedService.ListClubFlights` are server streams, and the app reads each message as it arrives. With Caddy, use `flush_interval -1` in `reverse_proxy`, see `server/Caddyfile`. With nginx, set `proxy_buffering off;`. A proxy that speaks only HTTP/1.1 to the client works for the Connect protocol, but not for gRPC clients.

With Caddy, use this configuration for production: `sync.example.com { reverse_proxy localhost:8090 { flush_interval -1 } }`.

The server limits sign in and sign up requests to 2 per 3 seconds for each client. It reads the client address from the last `X-Forwarded-For` entry. When the limit is reached, the Connect calls answer `RESOURCE_EXHAUSTED` with a `RetryInfo` detail. Caddy sets `X-Forwarded-For` by default. With nginx, add `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`.

The server allows every origin and exposes the headers that the Connect protocol needs. To allow only your app, restrict the origin at the proxy.

## Clubs

A pilot can share single flights with a club. Club members see the summary of a shared flight and its track. They cannot change them. The original file is visible only when the pilot allows it. The summary has pilot, date, site, glider, duration, distance, altitude, thermals and XC score. Nothing else leaves the logbook.

Club administration is not part of the spec. Creating clubs, invites, roles, applications and tags is up to the server. A hosted server like updrafthq offers its own admin site. In the kit, the admin manages clubs with the `club` CLI commands above. In the app, a pilot who opens an invite link joins the club and can leave it again. Roles are owner, admin and member.

A pilot shares a flight when the pilot lists the club in `data.clubs` of the flight. The server keeps the summary, `hasTrack` and `allowOriginal` in the club feed. So a club feed never loads the heavy flight data. A pilot can only share with a club the pilot belongs to. When a pilot leaves a club or is removed, the flights of this pilot show as deleted in the feed of the other members. Every call on a club that the pilot does not belong to answers `NOT_FOUND`.

## What the server offers

`MetaService.GetCapabilities` announces what a start of the kit offers:

| Feature                                           | When                                              |
| ------------------------------------------------- | ------------------------------------------------- |
| Password sign in, sync, track files, export, clubs | Always. Clubs are `FEATURE_CLUBS`.               |
| Sign up                                           | `UPDRAFT_SIGNUP=true`                             |

The kit keeps to the basics. It does not offer club applications with questions, club tags, usage and account limits, the league, fly days, badges, kudos, comments, notifications, watch streams, public flights and scenes (`FEATURE_DISCOVER`), live tracking (`FEATURE_LIVE`) and OAuth. These calls answer `UNIMPLEMENTED` and the server does not announce them. Account export and account delete work.

## Limits and conflicts

The server announces these limits:

| Limit           | Value |
| --------------- | ----- |
| `maxPage`       | 100   |
| `maxItemBytes`  | 1 MB  |
| `maxTrackBytes` | 5 MB  |

A track is stored inside the database file. It counts against the disk and the backup size.

The server keeps the whole database in memory as a cache. The disk is the main copy. Plan the memory of the host for the size of your data.

The server never merges. If two devices change the same item, the server answers `FAILED_PRECONDITION` with the current item. The app shows that item and the user applies the change again.

## Backups

Everything is in the `data` volume: `updraft.db` and its write-ahead log files `updraft.db-wal` and `updraft.db-shm`. To make a backup, use one of these methods:

- Stop the server and copy the folder.
- With the server running, make a consistent copy with SQLite: `sqlite3 updraft.db '.backup backup.db'`.

To restore a backup, stop the server, put the file back as `updraft.db` and remove the old `-wal` and `-shm` files.

## Point the app at the server

Users enter the address in the Sync section of the logbook. Use `https`. The app accepts plain `http` only for `localhost` and `127.0.0.1`.

To fill in the address for everyone who opens your hosted app, edit the `config.json` at the root of the site. The app ships an empty one (`{}`), which means no preset. Replace it with:

```json
{ "sync": { "url": "https://sync.example.com" } }
```

- If you build the app yourself, edit `static/config.json` before you run `npm run build`.
- Otherwise, replace the file next to `index.html` on the web server.

The app reads the file at every start. The service worker never caches it, so a change applies at the next load. A missing or invalid file means no preset. An address that a user typed always wins over the file. The server must allow the origin of your app, see [HTTPS and CORS](#https-and-cors).

To test a server, see [Testing your server](server/README.md#testing-your-server).
