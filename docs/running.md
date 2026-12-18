# Running Polar

## Start

```sh
./start_gcs.sh
```

The launcher:

1. checks Docker, the required ROS packages (`rosbridge_server`, `rosapi`, `farol2_interfaces`) and that ports 9090 and 5180 are free;
2. builds the Polar image (cached after the first run);
3. starts **rosbridge + rosapi** natively, using your ROS environment and `ROS_DOMAIN_ID`;
4. starts the Polar server container.

Open **http://localhost:5180**, or **http://\<gcs-ip\>:5180** from another machine.

The launcher does not start a simulator or any vehicle software, and it never sends vehicle commands.

## Stop

Press **Ctrl+C** to stop both rosbridge and the container. If either one exits on its own, the launcher stops the other.

If the launcher was killed and the container is still running:

```sh
docker compose -p polar-gcs -f compose.gcs.yaml stop
```

## Remote operators

Each browser connects to rosbridge at `ws://<page host>:9090`. A remote operator therefore reaches it through the same address they used to open the page. To use a different bridge, change **Rosbridge URL** in ⚙ **Settings** (saved per browser). A page served over HTTPS needs a `wss://` bridge.

The Polar server keeps its own connection to `ws://127.0.0.1:9090` for shared plot history, tuning and fleet operations.

## Where data lives

| Data | Stored in | Shared between operators |
| --- | --- | --- |
| Logbooks, shared telemetry settings | Docker volume `polar-gcs_gcs_data` | Yes |
| Telemetry plot history | Server memory, cleared on restart | Yes |
| Missions, surveys, CPF plans | Browser storage | No, export a file to share |
| Vehicle trails, colours, map layers, browser settings | Browser storage | No |

Browser storage belongs to the exact address you open, host **and** port. `localhost:5180` and `192.168.1.10:5180` count as two different browsers, so export missions and surveys before switching addresses.

To back up the logbooks (plain JSON files) while Polar is running:

```sh
docker compose -p polar-gcs -f compose.gcs.yaml cp polar:/app/data ./polar-backup
```

## Running without Docker

If the machine has Node.js 18+ and you manage rosbridge yourself:

```sh
npm ci
npm run build
POLAR_HOST=0.0.0.0 npm start
```

This serves the app on port 5180 and stores data under `./data/`. See [Configuration](configuration.md#server-environment) to change either. Run only one server per data folder: a lock file stops two servers from writing the same logbooks.
