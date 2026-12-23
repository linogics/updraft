# Development

The [README](../README.md) describes how to run the app. This page describes the code structure and the deployment.

Open the dev server as http://localhost:5173. Do not use http://127.0.0.1:5173, because the kk7 thermal tiles reject 127.0.0.1.

## Architecture

```
src/lib/
  domain/     framework-free TypeScript: track formats, analysis, timeline, scene config (unit tested)
  storage/    IndexedDB flight repository, backup
  cesium/     3D viewer, terrain providers, flight layer, camera modes
  map/        shared tile sources (base maps, terrain)
  airspace/   openAIP tiles and styling
  thermals/   kk7 thermal and skyway overlay
  xc/         XC scoring in a Web Worker
  demo/       demo flights
  export/     PNG and MP4 rendering
  state/      studio state and browser preferences (Svelte runes)
  components/ Svelte UI
  ui/         colour scales and formatting
  data/       core plugin services (flights, prefs, sync)
  plugins/    plugin loader, plugin kinds and service registry
  sync/       sync engine, sync client and typed HTTP client
packages/analysis/  pure flight analysis as the workspace package @linogics/updraft-analysis
messages/     UI strings for English, German and French (Paraglide)
```

The dependency direction is `domain → storage / cesium / ui`. The domain layer has no browser or framework imports. The same code can run on a server later.

The diagram shows the main layers and the data flow.

![Architecture: the Svelte UI uses state, domain and plugins. The data services provide core services to the plugins and read storage and the sync engine. Storage keeps flights in IndexedDB. State keeps preferences in localStorage. The sync engine mirrors the flights and calls the server through the HTTP client.](diagrams/architecture.svg)

<details>
<summary>Text version</summary>

1. The Svelte UI (`components/`, `cesium/`) reads preferences from `state/`. It uses the analysis code in `domain/`. It loads plugins through `plugins/`.
2. `state/` saves the preferences in localStorage.
3. `storage/` uses the types from `domain/`. It reads and writes IndexedDB. IndexedDB has 11 stores: `summaries`, `tracks`, `originals`, `cameraPaths`, `xcScores`, `badgeStats`, `sync`, `syncState`, `routes` (saved plans), `gliders` (glider profiles) and `designs` (cached glider designs).
4. `data/` provides the core services to the plugins. The flights service reads `storage/`. The sync service reads the status of the sync engine.
5. `SyncEngine` (`src/lib/sync/engine.svelte.ts`) mirrors the flights in `storage/` to the server.
6. `SyncEngine` calls the server through the typed client `src/lib/sync/api/http.ts`. The calls use HTTPS and follow the Connect server spec.

</details>

## Analysis package

`packages/analysis` is the npm workspace package `@linogics/updraft-analysis`. It holds the pure flight analysis: IGC parsing, geometry, phases and thermals, takeoff and landing, XC scoring, task scoring, badge progress, club stats and club tasks. It has no browser, UI or app imports, and eslint enforces this. The package ships TypeScript sources without a build step, so a consumer needs a bundler or a TypeScript runner. It exports `ANALYSIS_VERSION`, the package version, so a result can name the code that computed it. The app imports the modules by path, for example `@linogics/updraft-analysis/domain/geo`. The package declares its own copies of the plugin API types `Fix`, `Flight`, `LeagueRule` and `BadgeFlight`, and a test in the app checks that they match `src/lib/plugins/api.d.ts`.

## Deployment

Push a `v*` tag to start `.github/workflows/deploy.yml`. The workflow runs the check, runs the tests and builds the app. Then it deploys `build/` to GitHub Pages at https://updraft.linogics.io (`static/CNAME`). The command `gh release create vX.Y.Z` pushes the tag. A merge to `main` does not deploy. To deploy a version again, run the workflow by hand and pick its tag.

Do this setup one time:

1. In the repository settings, set the Pages source to "GitHub Actions".
2. Set the custom domain to `updraft.linogics.io` and enforce HTTPS.
3. In the `github-pages` environment, allow only tags that match `v*` to deploy.
4. In DNS, add `CNAME updraft -> linogics.github.io`.

## Prepared for a backend

- Domain types are plain JSON. The analysis functions are pure. They can run on the server without a change.
- `SceneConfig` in the URL describes the complete studio view. It can become a stored scene behind a share link.
- Flight IDs are UUIDs.
- `loadRuntimeConfig` (`src/lib/config.ts`) reads the runtime config. You can add an API base URL there.
- To add server routes, change the SvelteKit adapter from `adapter-static` to `adapter-node`.

## Sync

Without a server, IndexedDB is the main copy. With a server and a session, the server is the main copy and IndexedDB is a cache. The server speaks the [Connect server spec](server/README.md). The typed client is `src/lib/sync/api/http.ts`. The app-wide `syncClient` (`src/lib/sync/client.svelte.ts`) holds the server address and the session. It signs in, gives the repository its `RemoteWriter` (`src/lib/sync/remote.ts`) and runs the pull engine (`SyncEngine`, `src/lib/sync/engine.svelte.ts`).

- The app stores a flight as three parts: the metadata (the summary, `hasTrack`, `clubs`, `club`), the track (`tracks`) and the imported file (`originals`). The synced item `data` is the metadata. A manual entry is a flight with `hasTrack: false`.
- With a remote, every repository write goes to the server first. The cache changes only after the server accepted the write. The write sets `times[field]` for each changed field. The `sync` store (`collection:id`) keeps the server version of each item. Without a server, the repository writes no `sync` records. XC scores are a cache. They never sync.
- A create sends `PutItem` with the `create` precondition. An update sends the stored version.
- If the server cannot be reached or refuses the write with `RESOURCE_EXHAUSTED`, the change stays in the cache and the `sync` record gets a `pending` number. A refused delete leaves a tombstone record (`deleted`) with the last server version. Each sync run sends the pending records in `pending` order, so a write then a delete of the same item ends deleted, and a delete then a re-create ends created. On a conflict (`FAILED_PRECONDITION` or `ALREADY_EXISTS`), the cache takes the server item and the write throws a `ConflictError`. The UI shows it as a toast. The user applies the change again. There is no merge.
- After the server accepted a flight item, the app uploads the original file and the parsed `track.json` one time. A failed upload is retried by the next pull. A pulled flight shows in the logbook from its metadata. The app fetches its fixes on first use.
- A run of the engine goes through `flights`, `camera-paths`, `routes` and `gliders`. For each collection, it pulls the changes from the stored cursor, page by page. A pulled item replaces the cached one. Then the run retries unfinished track uploads.
- When the user signs in to an account for the first time, `uploadAll` sends all local records. A record that fails is listed in the sync panel.
- While the user is signed in and the browser is offline, `syncClient.readOnly` is true. The app shows a banner and disables the write actions.
- Preferences never sync. They stay in localStorage on each device. A backup includes them (`src/lib/storage/backup.ts`).
- `start()` pulls on start, on `focus` and on `online`. `stop()` removes the listeners.
- The tests run the engine and the client against `createMemoryServer` (`src/lib/sync/api/memory-server.ts`). The e2e tests serve it through `page.route`.

The server contract is the proto files in `proto/updraft/v1alpha1`. The [server guide](server/README.md) explains it. The reference server in `packages/kit`, with its Docker files in `server/`, is described in [self-hosting.md](self-hosting.md).

### Known limits

Each limit is acceptable for a club-sized server. The code marks each limit with a `shortcut:` comment.

- The client sends `times` with its own clock. The server stores them as they are. A device with a wrong clock sends wrong times.
- After the server rejects the token, the panel shows the account until sign out. Sync reports the error.
- The app does not split the data of the device per account. Each sign in compares the whole cache with the server and asks which copy to keep.
- The club pilot filter is page state. A reload clears it.

These items are not tested end to end yet:

- Sharing and the club page against a real server. The contract suite covers the server. The UI tests use only a mocked server.
- A second pilot who opens a shared flight.
- The side menu at phone width.

### Possible next steps

- Warn the user before the upload of local data to a different account. Or offer to clear the device first.
- Score free distance separately for the club rankings.
- Keep the club tab and the pilot filter in the URL.

## Performance

There are two manual benchmark suites. CI does not run them, because the timing of the runners is noisy.

- `npm run bench` measures the domain code on a synthetic 8 h flight (28 801 fixes at 1 Hz). The code is in `src/lib/bench/`.
- `npm run bench:ui` uses Playwright to time the import, the play, the seek and a logbook with 300 flights. The code is in `e2e/perf.spec.ts`.

Run `npm run bench:ui -- --headed` on a machine with a GPU. Headless Chromium and machines without a GPU render WebGL on the CPU. Then the frame times have no meaning. The play test prints the WebGL renderer that it got.

Budgets:

- Parse and store of an 8 h flight: under 1 s.
- Studio page ready after that: under 2 s.
- Frames: under 16 ms.
- Main-thread tasks: under 50 ms.
- UI response: under 100 ms.

A test fails when it breaks its budget.

Baseline from 2026-11-23 (container without GPU):

| Step | Time |
|---|---|
| readIgc | 74 ms |
| analyzeFlight | 64 ms |
| smoothPath | 39 ms (was 58 ms) |
| writeGpx / writeIgc | 80 / 55 ms |
| Import 8 h flight until studio ready | 3.9 s, longest task 0.6 s (was 6.3 s and 2.3 s) |
| Logbook with 300 flights, list ready | 0.4 s |

Measurement on an Apple M3 Max with a headed browser (2026-11-23). All values are inside the budget: parse and store 36 ms, studio page ready 0.7 s, play frame p95 7 ms, seek p50 14 ms, logbook list 82 ms.
