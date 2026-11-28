# Self-hosting

updraft is local-first. Your flights stay in your browser. Sync is optional. When you turn it on, the app copies your flights, manual entries, camera paths, saved plans and some settings to a server that you run yourself.

The app speaks the [server spec v2](server/README.md). The folder `server/` in this repository is a reference kit for this spec. It runs on [PocketBase](https://pocketbase.io), one small binary with SQLite inside. To write a server in another language, read the [server guide](server/README.md).

This page is for the admin who runs the server. Users connect from the Sync section of the logbook, see [Point the app at the server](#point-the-app-at-the-server).

## How it works

### The parts

The browser app is a static site. It calls the sync API over HTTPS. A reverse proxy receives these calls and sends them to PocketBase on `localhost:8090`. The hooks in `pb_hooks` serve the routes under `/api/updraft/v2`. The migrations in `pb_migrations` create the collections. PocketBase keeps its data in the `pb_data` volume: the SQLite database and the track files.

![Deployment: the browser app and the admin browser reach PocketBase through a reverse proxy. PocketBase stores its data in the pb_data volume. An OAuth provider redirects back to the proxy.](diagrams/deploy-topology.svg)

<details>
<summary>Text version</summary>

1. The browser app is a static site. It can read an optional `/config.json` that presets the server address.
2. The app sends sync calls over HTTPS to a reverse proxy (Caddy or nginx). The proxy sets `X-Forwarded-For`.
3. The proxy sends the calls over plain HTTP to PocketBase on port 8090. This port is open on localhost only.
4. PocketBase runs the hooks from `pb_hooks`. They serve the routes under `/api/updraft/v2`. PocketBase applies the migrations from `pb_migrations` at the first start.
5. PocketBase stores the SQLite database and the track files in the `pb_data` volume.
6. For OAuth sign in, the app opens a popup. The server redirects the popup to the provider. The provider redirects back to `<UPDRAFT_PUBLIC_URL>/api/updraft/v2/auth/callback`. The server sends the result to the app page `/oauth-callback.html`.
7. The admin opens the superuser dashboard at `/_/` through the proxy. There the admin manages the collections `users`, `clubs` and `club_members`.

</details>

### A sync session

The app asks the server what it can do. Then the user signs in and the app gets a session token. For each collection, the app downloads the changes since its last cursor. Then it uploads its own changes. If two devices changed the same item, the server answers 412 and the app merges the two copies field by field. Track files and club feeds have their own routes.

![Sequence of a sync session between the app and the server: capabilities, sign in, catch up, write with merge on 412, track upload, clubs.](diagrams/sync-session.svg)

<details>
<summary>Text version</summary>

1. The app calls `GET /`. The server answers with its capabilities: sign in methods, clubs and limits.
2. The user signs in with a password or with OAuth. The server answers with a session token.
3. For `flights`, `camera-paths`, `prefs` and `routes`, the app calls `GET /{collection}?since=cursor`. It repeats the call while the answer says `more`.
4. The app sends `PUT /{collection}/{id}` with `If-None-Match: *` to create an item, or with `If-Match` to change it.
5. If the server answers 412, the app merges the current item with its own item. For each field, the newer `times` entry wins. Then the app sends the `PUT` again.
6. For a flight with a track, the app sends `PUT /flights/{id}/track` and `PUT /flights/{id}/track.json`.
7. With clubs on, the app calls `GET /clubs` and `GET /clubs/{clubId}/flights`.

</details>

The full description is in the [server guide](server/README.md#a-sync-session).

### What stays on the device

The table shows which data goes to your server and which data stays on the device.

![Data on the device and on the server. Flights, camera paths, saved plans and some settings sync. API keys sync on opt-in. Shared flights go to a club feed. All other data stays on the device.](diagrams/local-vs-server.svg)

<details>
<summary>Text version</summary>

| Data                                                                                          | Where it lives                      | Goes to the server                                         |
| --------------------------------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------- |
| Flight metadata, including manual entries, club list and club summary                         | IndexedDB `summaries`               | Yes                                                        |
| Track as original file and as parsed fixes (`track.json`)                                     | IndexedDB `originals` and `tracks`  | Yes                                                        |
| Camera paths                                                                                  | IndexedDB `cameraPaths`             | Yes                                                        |
| Saved plans of the planner                                                                    | IndexedDB `routes`                  | Yes                                                        |
| Settings `units`, `thermalPrefs`, `airspacePrefs`, `thermalOverlayPrefs`, `xcLeague`, `xcEnabled`, `altRef` | localStorage                        | Yes                                                        |
| `cesiumIonToken` and `openaipKey`                                                             | localStorage                        | Only when the user turns on **Sync API keys**. Plain text. |
| Summary and track of a flight that the pilot shares with a club                               | IndexedDB                           | Only on request. Club members can read it, not change it.  |
| Studio layout, logbook and planner panel layouts, planner sidebar, language                   | localStorage                        | No, by design                                              |
| Installed plugin list and plugin grants                                                       | localStorage                        | No, by design. A plugin runs with full trust, so a server write must not install code. |
| Plugin code                                                                                   | Cache API                           | No, by design                                              |
| Sync config and session token                                                                 | localStorage                        | No, by design                                              |
| Glide calculator inputs (`updraft.glide`)                                                     | localStorage                        | No. This is a known gap, see issue #190.                   |
| Planner route                                                                                 | In the page URL only                | No. This is a known gap, see issue #193.                   |
| `xcScores` and `badgeStats`                                                                   | IndexedDB                           | No. The app recomputes them.                               |

</details>

## Set up

1. Start the server: `docker compose -f server/compose.yaml up -d --build`. The image downloads the pinned PocketBase release and checks its sha256. The data lives in the `pb_data` volume.
2. Create the admin: `docker compose -f server/compose.yaml exec pocketbase pocketbase superuser upsert you@example.com 'a-long-password' --dir=/pb/pb_data`.
3. Open `http://localhost:8090/_/` and sign in.
4. In the `users` collection, add the pilots (email and password). Public signup is off. To allow it, start the server with `UPDRAFT_SIGNUP=true`, see [Environment variables](#environment-variables). Do not open the create rule of `users`. Signup goes through the hook.

The first start applies `server/pb_migrations`. It creates the collections `items`, `tracks`, `clubs` and the others. All of them are closed. Only the superuser dashboard can read or change them. The hooks `server/pb_hooks/updraft.js` and `server/pb_hooks/updraft-v2.pb.js` serve the whole server spec under `/api/updraft/v2`. Every write checks the item version. It also takes the next number of one server counter in one transaction.

`server/pb_hooks` is required. Docker mounts it. Without Docker, do these steps:

1. Download PocketBase v0.40.6.
2. Run `./pocketbase serve --migrationsDir server/pb_migrations --hooksDir server/pb_hooks --automigrate=false`.

If a hoster manages the server, upload both folders. When the hooks are missing, the app reports that the server kit is outdated. Automigrate is off, so settings that you change in the dashboard do not write new migration files into the repository.

## Environment variables

| Variable              | Effect                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `UPDRAFT_SIGNUP`      | `true` lets anyone create an account through `POST /api/updraft/v2/auth/signup` or an OAuth sign in. The default is off.       |
| `UPDRAFT_APP_ORIGINS` | The exact origins of the app, separated by commas. Required for OAuth sign in.                                                 |
| `UPDRAFT_PUBLIC_URL`  | The public HTTPS address of the server. Required for OAuth sign in. If one of the two is missing, the app offers no provider.  |

With Docker Compose, put the variables in the shell or in a `.env` file next to `server/compose.yaml`. Then restart the server:

```sh
UPDRAFT_SIGNUP=true docker compose -f server/compose.yaml up -d
```

Without Docker, export the variables before you run `./pocketbase serve`.

## HTTPS and CORS

A page that is served over HTTPS cannot call a plain HTTP server. So put a reverse proxy, for example Caddy or nginx, in front of port 8090 on the same host. Serve the proxy over HTTPS. The compose file opens port 8090 on localhost only.

With Caddy, use this configuration: `sync.example.com { reverse_proxy localhost:8090 }`.

The server limits sign in, signup and OAuth requests to 2 per 3 seconds for each client. It reads the client address from the last `X-Forwarded-For` entry. When the limit is reached, it answers 429 with a `Retry-After` header. Caddy sets `X-Forwarded-For` by default. With nginx, add `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`.

PocketBase allows every origin by default. The hooks expose the headers `ETag` and `Retry-After` to the app. To allow only your app, add `--origins=https://your-app.example` to the `serve` command.

## Sign in with Google, GitHub and others

1. In the dashboard, open the settings of the `users` collection. Go to Options, enable OAuth2 and add a provider.
2. Set these environment variables on the server:
   - `UPDRAFT_PUBLIC_URL`: the address of the server, for example `https://sync.example.com`.
   - `UPDRAFT_APP_ORIGINS`: the exact origins of the app, separated by commas, for example `https://updraft.example.org`. The server sends the sign in result only to these origins.
3. In the console of the provider, set `<UPDRAFT_PUBLIC_URL>/api/updraft/v2/auth/callback` as the redirect URL.

The app lists the enabled providers next to the password form. The sign in opens a popup, so the user must start it with a click. The app needs the page `/oauth-callback.html`. It ships with the app.

The server links the provider to the account whose email matches the primary email of the provider. If `UPDRAFT_SIGNUP` is not set, an OAuth sign in works only for an existing account. So create the account with exactly that email. Set `UPDRAFT_SIGNUP=true` to let people create accounts when they sign in. This setting also lets the app show **Create account** next to the password form.

## Clubs

A pilot can share single flights with a club. Club members see the summary of a shared flight and its track. They cannot change them. The summary has pilot, date, site, glider, duration, distance, altitude, thermals and XC score. Nothing else leaves the logbook.

The app never creates clubs. You create them in the dashboard:

1. Open `http://localhost:8090/_/` and the `clubs` collection. Add a record with the club name.
2. Open `club_members`. Add one record for each pilot. Set the club and the pilot (a record of `users`).

The pilots see the club in the app after their next sync. A club needs no other setup. If the `clubs` collection does not exist, the server announces `clubs: false`.

- To remove a pilot from a club, delete the `club_members` record. The flights of this pilot then show as deleted in the feed of the other members.
- To add a pilot, add a record. The new member sees the flights that the pilot already shared with the club.

A pilot shares a flight when the pilot lists the club in `data.clubs` of the flight. The server keeps the summary (`data.club`) in `club_entries`. So a club feed never loads the heavy flight data. An unknown club, a club that the pilot does not belong to, and a flight that is not shared all get the same 404 answer.

The records API of PocketBase is closed for all of these collections. The routes run as superuser and check ownership and membership in code.

## Limits and conflicts

The server announces these limits:

| Limit           | Value |
| --------------- | ----- |
| `maxPage`       | 200   |
| `maxItemBytes`  | 1 MB  |
| `maxTrackBytes` | 20 MB |

A track is a file next to the database. It counts against the disk and the backup size.

The server never merges. If two devices change the same item, the server answers 412 with the current item. The app then merges the two copies field by field.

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
