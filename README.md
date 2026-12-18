<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="branding/POLAR_logo_text.svg">
  <img src="branding/POLAR_logo_text_on_light.svg" alt="Polar" width="420">
</picture>

**Platform for Operations and Logistics of Autonomous Robots**

A browser-based ground control station for marine robots running Farol2 on ROS 2.

![ROS 2](https://img.shields.io/badge/ROS_2-Jazzy-22314E?logo=ros&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

[Install](docs/installation.md) · [Run](docs/running.md) · [User guide](docs/user-guide.md) · [Troubleshooting](docs/troubleshooting.md)

</div>

![Polar showing three vehicles surveying over bathymetry, with the vehicle list and a telemetry window open](docs/images/polar-overview.webp)

## Features

- **Automatic vehicle discovery.** Any Farol2 vehicle publishing navigation shows up on the map with a live/stale status, a heading marker and a recorded trail. No per-vehicle setup.
- **Telemetry.** Each vehicle gets a floating window. Expand it for inner-loop and path-following plots that every operator on the GCS shares.
- **Commands.** Go-to waypoints, stop, dive/surface, path-following start/stop, and live PID and controller-gain tuning.
- **Mission planning.** Preset or hand-drawn paths, cooperative multi-vehicle (CPF) surveys, and Ponte mission-file compatibility.
- **Map layers.** Satellite, OpenStreetMap, EMODnet bathymetry, OpenSeaMap seamarks and OSM nautical objects.
- **Shared field logbook.** Timestamped trial notes for everyone connected to the GCS.

## Quick start

On a Linux machine with Docker:

```sh
git clone https://github.com/dsor-isr/polar.git && cd polar
./start_gcs.sh
```

Open **http://localhost:5180**, or `http://<gcs-ip>:5180` from another machine. **Ctrl+C** stops it.

Polar connects to a rosbridge on port 9090. If nothing runs one yet (your simulation may already start it), use `./start_gcs.sh --rosbridge` to let Polar start it. That needs ROS 2 and Farol2 installed natively.

See [Installation](docs/installation.md) for the full requirements, or [Development](docs/development.md) to run from source without Docker.

## How it fits together

```mermaid
flowchart LR
  B[Operator browsers]
  subgraph GCS [GCS computer]
    S["Polar server · Docker<br/>:5180"]
    R["rosbridge + rosapi<br/>:9090"]
  end
  V["Vehicles<br/>Farol2 · ROS 2"]
  B -->|UI, logbook,<br/>plots| S
  B <-->|navigation,<br/>commands| R
  S <-->|history, tuning,<br/>fleet operations| R
  R <-->|DDS| V
```

Polar is just the web app. It runs in a container and only needs Docker. It reaches ROS through rosbridge, which needs ROS 2 and Farol2's message types, so rosbridge runs wherever those are installed: started by your simulation, or natively with `./start_gcs.sh --rosbridge`. The Polar server keeps one shared connection to rosbridge for plot history, tuning and fleet operations. Browsers connect to rosbridge directly for live navigation and simple commands.

## Documentation

| Guide | What's in it |
| --- | --- |
| [Installation](docs/installation.md) | Requirements and one-time GCS setup |
| [Running](docs/running.md) | Starting, stopping, remote operators and where data is stored |
| [Configuration](docs/configuration.md) | `gcs.local`, in-app settings and environment variables |
| [User guide](docs/user-guide.md) | Map, vehicles, telemetry, commands, planners and logbook |
| [ROS interfaces](docs/ros-interfaces.md) | Every topic and service Polar uses |
| [Mission files](docs/mission-files.md) | Polar JSON and legacy Ponte text formats |
| [Troubleshooting](docs/troubleshooting.md) | Common problems and fixes |
| [Development](docs/development.md) | Dev server, tests and code layout |

## Status

Polar is replacing the legacy Ponte GCS and is under active development. The automated tests use a simulated rosbridge peer, not a live ROS graph. Before relying on a command in the field, check it on your own vehicles, in simulation first.
