# Installation

Polar is installed on the Linux ground control station (GCS) computer. The web server runs in Docker. rosbridge runs natively, alongside ROS. Operators only need a web browser.

## Requirements

| Requirement | Notes |
| --- | --- |
| Linux | Docker host networking is required. |
| Docker Engine with the Compose plugin | `docker compose version` must work for your user without `sudo`. |
| Python 3 | Runs the launcher. |
| ROS 2 | Tested with Jazzy. |
| rosbridge suite | `sudo apt install ros-jazzy-rosbridge-suite` installs `rosbridge_server` and `rosapi`. |
| Farol2 workspace, built | It provides `farol2_interfaces` and the other Farol2 message and service types that rosbridge needs to translate. |
| Internet access (optional) | Used for satellite imagery and the online map layers. Vehicles and commands work offline, but the map background stays blank. |

Node.js is not needed on the GCS. You only need it for [development](development.md).

## Install

1. **Clone the repository.**

   ```sh
   git clone https://github.com/dsor-isr/polar.git
   cd polar
   ```

2. **Point the launcher at ROS and Farol2.** Skip this if you always start Polar from a shell that already has both sourced.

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
