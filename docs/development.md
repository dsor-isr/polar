# Development

You need Node.js 18+ and npm. Browser tests also need Chromium, and the launcher tests need Python 3.

```sh
npm install
npm run dev         # UI and APIs on http://127.0.0.1:5173
```

`npm run dev` serves the UI, the logbook API and the telemetry API, storing data in `./data/`. It expects rosbridge to be running already. To start a local rosbridge alongside it, run this from a shell with ROS and Farol2 sourced:

```sh
npm run dev:ros     # rosbridge + rosapi + Vite; Ctrl+C stops both
```

Extra arguments are passed through to Vite, for example `npm run dev:ros -- --open`. To change browser defaults, create a `.env.local` file (see [Configuration](configuration.md#build-time-browser-defaults)).

## Scripts

| Command | Does |
| --- | --- |
| `npm run build` | Type-checks, then builds the UI (`dist/`) and the server (`build-server/`) |
| `npm start` | Runs the built server on port 5180 |
| `npm run preview` | Serves the built UI through Vite |
| `npm test` | Unit and API tests |
| `npm run test:e2e` | Playwright browser tests |
| `npm run test:gcs` | Launcher lifecycle tests (Python only, no Docker or ROS needed) |

## Tests

Browser tests use `/usr/bin/chromium`; set `CHROMIUM_PATH` to use another installation. They need internet access for map imagery.

ROS behaviour is tested against a **simulated rosbridge peer**, not a live ROS graph. Passing tests do not validate a real deployment, so check vehicle-facing changes in simulation.

Opt-in checks against live external map services:

```sh
LIVE_OSM=1      npm run test:e2e -- tests/browser/baseMap.spec.ts       --grep 'live OpenStreetMap'
LIVE_EMODNET=1  npm run test:e2e -- tests/browser/mapLayers.spec.ts     --grep 'live EMODnet'
LIVE_NAUTICAL=1 npm run test:e2e -- tests/browser/nauticalLayers.spec.ts --grep 'live nautical'
```

## Code layout

| Path | Contents |
| --- | --- |
| `src/map/` | Main screen (`MapView.tsx`), sidebar, map layers, coordinates, right-click menu |
| `src/ros/` | rosbridge client (`rosbridge.ts`) and React vehicle state (`useRosVehicles.ts`) |
| `src/vehicles/` | Navigation message validation, markers, telemetry windows, commands |
| `src/telemetry/` | Inner-loop and path-following plots, PID and PF tuning dialogs |
| `src/missions/` | Mission geometry, Mission designer, file formats |
| `src/cpf/`, `src/survey/` | Survey planner; `cpf/` holds its fleet paths, fleet assignment and gain tuning |
| `src/trails/` | Trail recording and IndexedDB storage |
| `src/windows/` | Floating-window placement, resizing and tiling |
| `src/logbook/`, `src/measurement/`, `src/settings/` | Logbook, Measure tool, Settings |
| `server/` | Node HTTP server: logbook storage, telemetry collector, PID/PF/CPF endpoints |
| `shared/` | Types and validation shared by browser and server |
| `scripts/` | `runGcs.py` (GCS launcher), `devWithRos.ts` |
| `docker/` | Image build (`Dockerfile`, `Dockerfile.dockerignore`) and the GCS Compose service |
| `tests/` | Unit tests; `tests/browser/` Playwright; `tests/fixtures/` simulated data |

ROS handling stays out of UI components: `rosbridge.ts` owns the protocol, and components read validated messages. Every external input is validated at runtime. The application has no mock or demo mode; simulated data exists only under `tests/`.

## Further reading

- [`AGENTS.md`](../AGENTS.md): coding conventions.
- [`design/project.md`](design/project.md): requirements, architecture decisions and detailed behaviour, plus Farol2 interface findings.
- [`design/legacy-mission-design.md`](design/legacy-mission-design.md): how Ponte's mission designer works.
