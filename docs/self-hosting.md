# Self-hosting

Without a server, your flights stay in your browser. A server is optional. When you connect to a server and sign in, the server is the main copy of your flights, manual entries, camera paths and saved plans. The browser keeps a cache. Every change goes to the server first. If the server cannot be reached, the logbook is read-only.

The app speaks the server spec. It is a set of ConnectRPC services, described in the `.proto` files in `proto/updraft/v1alpha1/`. The folder `server/` in this repository is a reference kit for this spec. It is a small Go program that uses [PocketBase](https://pocketbase.io) as a library, with SQLite inside. The kit implements the core of the spec: sign in, sync, track files and clubs. Every other feature answers `UNIMPLEMENTED`. To write a server in another language, read the [server guide](server/README.md).

This page is for the admin who runs the server. Users connect from the Sync section of the logbook, see [Point the app at the server](#point-the-app-at-the-server).

## How it works

### The parts

The browser app is a static site. It calls the sync API over HTTPS. A reverse proxy receives these calls and sends them to the server on `localhost:8090`. The server serves the Connect services at `/updraft.v1alpha1.<Service>/<Method>` and the two OAuth routes under `/auth`. Its migrations create the collections. PocketBase keeps its data in the `pb_data` volume: the SQLite database and the track files.

![Deployment: the browser app and the admin browser reach PocketBase through a reverse proxy. PocketBase stores its data in the pb_data volume. An OAuth provider redirects back to the proxy.](diagrams/deploy-topology.svg)

<details>
<summary>Text version</summary>

1. The browser app is a static site. It can read an optional `/config.json` that presets the server address.
2. The app sends sync calls over HTTPS to a reverse proxy (Caddy or nginx). The proxy sets `X-Forwarded-For`.
3. The proxy sends the calls over plain HTTP to the server on port 8090. The proxy must not buffer responses, so streams reach the app message by message.
4. The server mounts the Connect services on the PocketBase router. It applies its migrations at the first start.
5. PocketBase stores the SQLite database and the track files in the `pb_data` volume.
6. For OAuth sign in, the app opens a popup. The server redirects the popup to the provider. The provider redirects back to `<UPDRAFT_PUBLIC_URL>/auth/callback`. The server sends the result to the app page `/oauth-callback.html`.
7. The admin opens the superuser dashboard at `/_/` through the proxy. There the admin manages the collections `users`, `clubs` and `club_members`.

</details>

### A sync session

The app asks the server what it can do. Then the user signs in and the app gets a session token. If the device and the server both hold data, the app asks the user which copy to keep. For each collection, the app downloads the changes since its last cursor. Every change of the user goes to the server first. If another device changed the same item, the server answers `FAILED_PRECONDITION` with the current item. The app puts that item in its cache and asks the user to apply the change again. Track files and club feeds have their own calls.

![Sequence of a sync session between the app and the server: capabilities, sign in, catch up, write, a conflict reloads the item, track upload, clubs.](diagrams/sync-session.svg)

<details>
<summary>Text version</summary>

1. The app calls `MetaService.GetCapabilities`. The server answers with its sign in methods, limits and features.
2. The user signs in with a password or with OAuth. The server answers with a session token.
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

1. Start the server: `docker compose -f server/compose.yaml up -d --build`. The image builds the Go program from `server/`. Caddy listens on `localhost:8090` and forwards to the server. The data lives in the `pb_data` volume.
2. Create the admin: `docker compose -f server/compose.yaml exec pocketbase updraft-server superuser upsert you@example.com 'a-long-password' --dir=/pb/pb_data`.
3. Open `http://localhost:8090/_/` and sign in.
4. In the `users` collection, add the pilots (email and password). Public signup is off. To allow it, start the server with `UPDRAFT_SIGNUP=true`, see [Environment variables](#environment-variables).

For a quick local test, start with `UPDRAFT_SEED=true`. An empty server then gets two pilots, `pilot-a@test.local` and `pilot-b@test.local`, both with the password `secret-pass-1`. Do not use this on a public server.

The first start applies the migrations that are compiled into the program. They create the collections `items`, `tracks`, `clubs` and the others. All of them are closed. Only the superuser dashboard can read or change them. The Connect handlers check ownership and club membership in code. Every write checks the item version. It also takes the next number of the counter of the account in one transaction. A club has its own counter for its feed.

The stock PocketBase release is not enough, because the spec handlers are part of the program. To run without Docker, build and start it with Go 1.27:

```sh
cd server
go build -o updraft-server .
./updraft-server serve --http=0.0.0.0:8090 --dir=./pb_data
```

## Environment variables

| Variable              | Effect                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `UPDRAFT_SIGNUP`      | `true` lets anyone create an account through `AuthService.SignUp` or an OAuth sign in. The default is off.                     |
| `UPDRAFT_SEED`        | `true` creates the test pilots `pilot-a@test.local` and `pilot-b@test.local` (password `secret-pass-1`) when the `users` collection is empty. For local tests only. |
| `UPDRAFT_APP_ORIGINS` | The exact origins of the app, separated by commas. Required for OAuth sign in.                                                 |
| `UPDRAFT_PUBLIC_URL`  | The public HTTPS address of the server. Required for OAuth sign in. If one of the two is missing, the app offers no provider.  |
| `UPDRAFT_LIMIT_STORAGE_BYTES` | The storage limit per account in bytes, counted over the items and the track files. A write that grows the usage past it fails with `RESOURCE_EXHAUSTED`. The default is 0, no limit. |
| `UPDRAFT_LIMIT_FLIGHTS` | The limit of flights per account. The default is 0, no limit. |

With Docker Compose, put the variables in the shell or in a `.env` file next to `server/compose.yaml`. Then restart the server:

```sh
UPDRAFT_SIGNUP=true docker compose -f server/compose.yaml up -d
```

Without Docker, export the variables before you run `./updraft-server serve`.

## HTTPS and CORS

A page that is served over HTTPS cannot call a plain HTTP server. So put a reverse proxy in front of the server and serve the proxy over HTTPS. The compose file ships a Caddy service for local tests. It listens on `localhost:8090` and forwards to the server.

The proxy must not buffer responses. `SyncService.ListChanges` and `FeedService.ListClubFlights` are server streams, and the app reads each message as it arrives. With Caddy, use `flush_interval -1` in `reverse_proxy`, see `server/Caddyfile`. With nginx, set `proxy_buffering off;`. A proxy that speaks only HTTP/1.1 to the client works for the Connect protocol, but not for gRPC clients.

With Caddy, use this configuration for production: `sync.example.com { reverse_proxy localhost:8090 { flush_interval -1 } }`.

The server limits sign in, signup and OAuth requests to 2 per 3 seconds for each client. It reads the client address from the last `X-Forwarded-For` entry. When the limit is reached, the Connect calls answer `RESOURCE_EXHAUSTED` with a `RetryInfo` detail. The OAuth routes answer 429 with a `Retry-After` header. Caddy sets `X-Forwarded-For` by default. With nginx, add `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`.

The server allows every origin and exposes the headers that the Connect protocol needs. To allow only your app, restrict the origin at the proxy.

## Sign in with Google, GitHub and others

1. In the dashboard, open the settings of the `users` collection. Go to Options, enable OAuth2 and add a provider.
2. Set these environment variables on the server:
   - `UPDRAFT_PUBLIC_URL`: the address of the server, for example `https://sync.example.com`.
   - `UPDRAFT_APP_ORIGINS`: the exact origins of the app, separated by commas, for example `https://updraft.example.org`. The server sends the sign in result only to these origins.
3. In the console of the provider, set `<UPDRAFT_PUBLIC_URL>/auth/callback` as the redirect URL.

The app lists the enabled providers next to the password form. The sign in opens a popup, so the user must start it with a click. The app needs the page `/oauth-callback.html`. It ships with the app.

The server links the provider to the account whose email matches the primary email of the provider. If `UPDRAFT_SIGNUP` is not set, an OAuth sign in works only for an existing account. So create the account with exactly that email. Set `UPDRAFT_SIGNUP=true` to let people create accounts when they sign in. This setting also lets the app show **Create account** next to the password form.

## Clubs

A pilot can share single flights with a club. Club members see the summary of a shared flight and its track. They cannot change them. The original file is visible only when the pilot allows it. The summary has pilot, date, site, glider, duration, distance, altitude, thermals and XC score. Nothing else leaves the logbook.

Pilots create and manage clubs in the app. An owner or admin creates an invite link, and a pilot who opens it joins the club. Roles are owner, admin and member. Do not add rows to `club_members` in the dashboard. A club then misses the entries of the flights that the new member shared. The server keeps them in step only when the app calls the club methods.

A pilot shares a flight when the pilot lists the club in `data.clubs` of the flight. The server keeps the summary (`data.club`), `hasTrack` and `allowOriginal` in `club_entries`. So a club feed never loads the heavy flight data. A pilot can only share with a club the pilot belongs to. When a pilot leaves a club or is removed, the flights of this pilot show as deleted in the feed of the other members. Every call on a club that the pilot does not belong to answers `NOT_FOUND`.

The records API of PocketBase is closed for all of these collections. The handlers run as the server and check ownership and membership in code.

Not in the kit: kudos, comments, notifications, club applications with questions, club tags, league scores, fly days, badges and watch streams. Account export and account delete work. These calls answer `UNIMPLEMENTED` and the server does not announce them.

## Limits and conflicts

The server announces these limits:

| Limit           | Value |
| --------------- | ----- |
| `maxPage`       | 200   |
| `maxItemBytes`  | 1 MB  |
| `maxTrackBytes` | 20 MB |

A track is a file next to the database. It counts against the disk and the backup size.

The server never merges. If two devices change the same item, the server answers `FAILED_PRECONDITION` with the current item. The app shows that item and the user applies the change again.

## Backups

Everything is in `pb_data`. To make a backup, use one of these methods:

- Stop the server and copy the folder.
- Use Settings, Backups in the dashboard.

To restore a backup, put the folder back.

## Point the app at the server

Users enter the address in the Sync section of the logbook. Use `https`. The app accepts plain `http` only for `localhost` and `127.0.0.1`.

To fill in the address for everyone who opens your hosted app, serve a `config.json` at the root of the site:

```json
{ "sync": { "url": "https://sync.example.com" } }
```

- If you build the app yourself, put the file at `static/config.json` before you run `npm run build`.
- Otherwise, add the file next to `index.html` on the web server.

The app reads the file at every start. The service worker never caches it, so a change applies at the next load. A missing or invalid file means no preset. An address that a user typed always wins over the file. The server must allow the origin of your app, see [HTTPS and CORS](#https-and-cors).

To test a server, see [Testing your server](server/README.md#testing-your-server).
