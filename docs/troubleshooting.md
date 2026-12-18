# Troubleshooting

## Starting the GCS

### `Cannot find ros2` or `Cannot find ROS package …`

These only happen with `--rosbridge`. Source ROS and your Farol2 workspace, or set `POLAR_ROS_SETUP` and `POLAR_FAROL_SETUP` in `gcs.local`. Run `ros2 pkg prefix rosbridge_server` to check.

### `Port 9090 is unavailable`

You used `--rosbridge`, but a rosbridge is already running, for example one your simulation started. Run plain `./start_gcs.sh` to use it instead. Run `ss -ltnp | grep 9090` to see what holds the port.

### `Polar's GCS container is already running`

Another launcher is active. Stop it, or if it was killed, run:

```sh
docker compose -p polar-gcs -f docker/compose.yaml stop
```

### Docker permission errors

Add your user to the `docker` group, then log out and back in.

## Connection

### ROS badge stays amber on the GCS itself

No rosbridge is running on port 9090. Start your simulation (or whatever provides the bridge), or restart with `./start_gcs.sh --rosbridge`.

### ROS badge stays amber on another machine

Open ⚙ Settings and check **Rosbridge URL**. It must point at the GCS address (`ws://<gcs-ip>:9090`), not `localhost`. Also make sure port 9090 is open in the GCS firewall.

### Vehicle list is empty while ROS is connected

- Check that the vehicles and rosbridge use the same `ROS_DOMAIN_ID`.
- Run `ros2 topic list | grep nav/filter/state` on the GCS. Polar only shows topics with that name.
- rosbridge must have `farol2_interfaces` sourced, or it cannot translate the messages.

### Vehicle stuck at "Waiting"

The topic exists but no valid message has arrived. Read the warning beside the ROS badge. Common causes are a QoS mismatch with the publisher, or rosbridge topic filters.

### Ref values, controller modes or Dive are missing

The bridge environment needs the full Farol2 workspace sourced (including `farol2_inner_loop` and `farol2_planning`), not just `farol2_interfaces`.

### Path-following tab says "no PF debug data is arriving"

rosbridge may be failing to import a stale `farol2_path_following` build. Its console shows an `undefined symbol` error. Rebuild that package cleanly: in the Farol2 workspace, delete `build/farol2_path_following` and `install/farol2_path_following`, then run `colcon build --packages-select farol2_path_following`.

## Map and data

### Map background is blank

Satellite and online layers need internet access. Failed tiles show a **Retry** button.

### Overpass says "zoom in", or shows nothing

It only loads from zoom level 11 onward. The default server covers Europe only; set `VITE_OVERPASS_URL` for other regions (see [Configuration](configuration.md)).

### Missions, surveys or trails disappeared

Browser data is tied to the exact address and port. You may have opened Polar through a different URL, for example `localhost` instead of the IP. Go back to the original address, or export the data there and import it on the new one.

### "This logbook folder is already used by another Polar server"

Only one server can own a logbook folder. Open the Polar instance that owns it, or stop that server first.
