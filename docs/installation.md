# Installation

Polar is a web app that runs in Docker on the ground control station (GCS) computer. Operators only need a web browser.

## Requirements

| Requirement | Notes |
| --- | --- |
| Linux | Docker host networking is required. |
| Docker Engine with the Compose plugin | `docker compose version` must work for your user without `sudo`. |
| Python 3 | Runs the launcher. Ubuntu includes it. |
| A rosbridge on port 9090 | Polar talks to ROS through it. Use one that is already running, for example one your simulation started, or let Polar start it (see below). |
| Internet access (optional) | Used for satellite imagery and the online map layers. Vehicles and commands work offline, but the map background stays blank. |

Polar itself needs neither Node.js, nor ROS, nor Farol2.

### Optional: let Polar start rosbridge

`./start_gcs.sh --rosbridge` runs rosbridge natively, so the machine also needs:

| Requirement | Notes |
| --- | --- |
| ROS 2 | Tested with Jazzy. |
| rosbridge suite | `sudo apt install ros-jazzy-rosbridge-suite` installs `rosbridge_server` and `rosapi`. |
| Farol2 workspace, built | It provides the Farol2 message and service types that rosbridge needs to translate. |

## Install

1. **Clone the repository.**

   ```sh
   git clone https://github.com/dsor-isr/polar.git
   cd polar
   ```

2. **Only for `--rosbridge`: point the launcher at ROS and Farol2.** Skip this step if you always start from a shell that already has both sourced.

   ```sh
   cp gcs.local.example gcs.local
   ```

   Then edit `gcs.local`:

   ```sh
   POLAR_ROS_SETUP=/opt/ros/jazzy/setup.bash
   POLAR_FAROL_SETUP=/path/to/farol2_ws/install/setup.bash
   ROS_DOMAIN_ID=0        # must match the vehicles
   ```

   `gcs.local` is ignored by Git. All options are listed in [Configuration](configuration.md#gcslocal).

3. **Open the firewall** so operator machines can reach TCP port **5180** (web UI) and port **9090** (rosbridge).

4. **Start Polar** as described in [Running](running.md). The first start builds the Docker image, which takes a few minutes.

## Updating

```sh
git pull
./start_gcs.sh    # rebuilds only what changed
```

Logbooks and shared settings are kept across rebuilds.
