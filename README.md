<h1 align="center">updraft</h1>
<p align="center"><img align="center" src="docs/updraft.png" alt="updraft" /></p>
<p align="center">
  <a href="https://github.com/linogics/updraft/actions/workflows/ci.yml"><img src="https://github.com/linogics/updraft/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/linogics/updraft/actions/workflows/deploy.yml"><img src="https://github.com/linogics/updraft/actions/workflows/deploy.yml/badge.svg" alt="Deploy"></a>
  <a href="Dockerfile"><img src="https://img.shields.io/badge/node-24-339933" alt="Node 24"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-BSD--3--Clause-green" alt="License: BSD-3-Clause"></a>
</p>

**updraft** is a web app for paraglider and hang glider pilots. It runs in the browser. Play back flight logs in 3D. Analyse thermals and glides. Score XC flights. Keep a logbook.

Live at https://updraft.linogics.io

## Features

| Feature                            | Description                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **3D and 2D studio**               | One or many pilots on a shared clock. A timeline like a video editor, camera modes and keyframed camera paths.                                                                                                                                                                                                                                            |
| **Flight analysis and XC score**   | Thermals, glides and flight stats. XC scores for XContest, FFVL, FAI or UK XC League.                                                                                                                                                                                                                                                                     |
| **Video export and route planner** | Render the studio view as an MP4 or PNG with overlays. Draw and share XC routes with thermal hotspots and airspaces.                                                                                                                                                                                                                                      |
| **Logbook and backup**             | The logbook is the start page, next to the navigation. Totals and breakdowns. Flights without a track. Backup of everything in one file.                                                                                                                                                                                                                  |
| **Local-first, no account**        | Runs fully in your browser. Flights and settings stay on your device. Optional sync goes only to a server that you run. No tracking or analytics. Map tiles load from public tile servers, see [Privacy](docs/help.md#privacy). Imports IGC, GPX, KML, FIT, TRK and GeoJSON. You can install it as an app. It is available in English, German and French. |

[docs/features.md](docs/features.md) lists all features. [docs/help.md](docs/help.md) explains how to use the app. Plugin authors start at [docs/plugins/README.md](docs/plugins/README.md). To sync between devices with your own server, see [docs/self-hosting.md](docs/self-hosting.md).

## Local development

Use Docker only. You do not need Node on the host.

```sh
# Development with hot reload on http://localhost:5173
# Use localhost, not 127.0.0.1. The kk7 thermal tiles reject 127.0.0.1
docker compose up dev

# Tests and type check
docker compose run --rm dev npm test
docker compose run --rm dev npm run check

# UI tests in Chromium, on the host (first run: npx playwright install chromium)
npm run test:ui

# Static build into build/
docker compose run --rm dev npm run build
```

`node_modules` is in a Docker volume. Editors on the host cannot resolve imports. After you change `package.json`, run `docker compose run --rm dev npm install`.

[docs/development.md](docs/development.md) describes the code structure and has notes for a future backend.

## Hosting

The app is a static site with no backend. Build it. Serve `build/` from any static host. Answer unknown paths with `404.html`.

The official instance deploys when a `v*` tag is pushed. `.github/workflows/deploy.yml` runs the check and the tests, builds the app and deploys it to GitHub Pages.

The keyless tile services (AWS Terrain Tiles, Esri World Imagery, OpenTopoMap, OpenStreetMap, IGN France, IGN España) are for moderate traffic. For heavy public use, host the tiles yourself or switch to a keyed provider. `src/lib/map/basemaps.ts` configures the sources.

## License

[BSD 3-Clause](LICENSE)
