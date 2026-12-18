# Configuration

Most installations only need `gcs.local`. Everything else has working defaults.

## gcs.local

`./start_gcs.sh` reads this optional file. Copy it from `gcs.local.example`. Every variable in it is exported to the launcher, so ROS middleware settings such as `RMW_IMPLEMENTATION` can go here too.

| Variable | Default | Purpose |
| --- | --- | --- |
| `POLAR_PORT` | `5180` | Web port. Cannot be 9090, which rosbridge uses. |
| `POLAR_ROS_SETUP` | current shell | With `--rosbridge`: ROS setup script, e.g. `/opt/ros/jazzy/setup.bash` |
| `POLAR_FAROL_SETUP` | current shell | With `--rosbridge`: Farol2 workspace `install/setup.bash` |
| `ROS_DOMAIN_ID` | current shell | With `--rosbridge`: must match the vehicles |

## In-app settings

Open the sidebar (**»**), then click ⚙ **Settings**.

| Setting | Default | Applies to |
| --- | --- | --- |
| Rosbridge URL | `ws://<page host>:9090` | This browser |
| Trail buffer size | 3600 points per vehicle (100–100000) | This browser |
| Telemetry history on the GCS | 300 s (30–3600) | All operators |
| GCS collector rosbridge URL | `ws://127.0.0.1:9090` | All operators. The GCS server must be able to reach it; the browser does not use it. |

## Server environment

These apply to `npm start` and the container. `./start_gcs.sh` sets them for you.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5180` | HTTP port |
| `POLAR_HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` to allow other machines. |
| `POLAR_LOGBOOK_DIR` | `data/logbooks` | Logbook folder |
| `POLAR_TELEMETRY_DIR` | `data/telemetry` | Shared telemetry settings |
| `POLAR_ROSBRIDGE_URL` | `ws://127.0.0.1:9090` | Initial collector URL. A value saved in Settings takes precedence. |

## Build-time browser defaults

To set these, create a `.env.local` file in the repository root (ignored by Git) with lines such as `VITE_OVERPASS_URL=https://…`. They only apply to `npm run dev` and `npm run build`; `./start_gcs.sh` excludes `.env*` files from the image. The values are baked into the browser bundle where anyone can read them, so never put secrets here.

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_ROSBRIDGE_URL` | `ws://<page host>:9090` | Default rosbridge URL |
| `VITE_TRAIL_MAX_POINTS` | `3600` | Default trail buffer size |
| `VITE_OVERPASS_URL` | `https://ovp.dresel.systems/api/interpreter` (covers Europe only) | Overpass endpoint for nautical objects |

Settings saved in the browser always take precedence over these defaults. Restart Vite after changing `.env.local`.
