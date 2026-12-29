# ROS interfaces

Polar talks to ROS 2 only through one rosbridge + rosapi instance on the GCS, either started with `./start_gcs.sh --rosbridge` or by something else such as your simulation. That instance must share a ROS domain with the vehicles and have the Farol2 workspace sourced so it can translate Farol2 message types. Polar never publishes or calls anything unless an operator explicitly asks it to.

Every vehicle-specific name below lives under the vehicle's namespace, shown as `/<vehicle>`. Polar discovers vehicles by looking for `/<vehicle>/nav/filter/state`, for example `/myellow0/nav/filter/state`, and uses the namespace as the vehicle ID.

Two components connect to rosbridge:

- **Browser:** each operator's browser, for live navigation and simple commands.
- **Server:** one shared connection from the Polar server, for plot history, tuning and fleet operations.

## Discovery

| Service | Used by | Rate |
| --- | --- | --- |
| `/rosapi/topics` | Browser, Server | Every 3 s |
| `/rosapi/services` | Server (path-following services), Browser (which vehicles can pause) | Every 3 s |
| `/rosapi/subscribers` | Browser: does this Farol2 have the pre-check mode? | On **Start pre-check** |

## Subscribed topics

| Topic | Type | Used by | Purpose |
| --- | --- | --- | --- |
| `/<vehicle>/nav/filter/state` | `farol2_interfaces/msg/NavigationState` | Browser, Server | Position, telemetry, trails |
| `/<vehicle>/inner_loop/status` | `farol2_inner_loop/msg/InnerLoopStatus` | Browser, Server | Controller modes |
| `/<vehicle>/inner_loop/ref/{velocity,attitude,angular_velocity}` | `geometry_msgs/msg/Vector3` | Browser, Server | Reference values |
| `/<vehicle>/inner_loop/ref/{depth,altitude}` | `std_msgs/msg/Float32` | Browser, Server | Reference values |
| `/<vehicle>/planning/vertical_status` | `farol2_planning/msg/VerticalManagerStatus` | Browser | Dive / Surface state |
| `/<vehicle>/mission_status` | `std_msgs/msg/Int8` | Server, Browser (Pre-checks tab) | Mission mode: 0 idle, 4 waypoint, 6 path following, 9 pre-check, 10 inner-loop check |
| `/<vehicle>/sensor/thruster_rpm` | `farol2_interfaces/msg/ThrusterRPM` | Browser (Pre-checks tab) | Measured RPM, port then starboard |
| `/<vehicle>/sensor/control_surface_angle` | `farol2_interfaces/msg/ControlSurfaceAngle` | Browser (Pre-checks tab) | Measured rudder angle, degrees |
| `/<vehicle>/allocation/rpm_command` | `farol2_interfaces/msg/ThrusterRPM` | Browser (Pre-checks tab) | RPM that Farol2 asks for |
| `/<vehicle>/allocation/control_surface_angle` | `farol2_interfaces/msg/ControlSurfaceAngle` | Browser (Pre-checks tab) | Rudder angle that Farol2 asks for |
| `/<vehicle>/pause_status` | `std_msgs/msg/Bool` | Browser | `true` paused, `false` unpaused. Used only for vehicles with an `unpause` service |
| `/<vehicle>/cpf/fleet` | `farol2_cpf/msg/CpfFleet` | Browser | The vehicle's CPF fleet: name, members, topology |
| `/<vehicle>/path_following/debug` | `farol2_path_following/msg/PFDebug` | Server | Path-following plots |
| `/simulation/stats` | `diagnostic_msgs/msg/DiagnosticArray` | Browser | SIM readout (optional) |

Subscriptions request at most 10 Hz with a queue of 1 (1 Hz for `/simulation/stats`). `mission_status`, `pause_status` and `cpf/fleet` are not throttled, so changes are never missed. `cpf/fleet` is latched, so Polar gets each vehicle's fleet as soon as it subscribes.

## Published topics

| Topic | Type | Sent when |
| --- | --- | --- |
| `/<vehicle>/mission_status` | `std_msgs/msg/Int8` `{data: 0}` | **Stop**, and when a pre-check ends |
| `/<vehicle>/mission_status` | `std_msgs/msg/Int8` `{data: 9}` | **Start pre-check**, and when the inner-loop button is let go |
| `/<vehicle>/mission_status` | `std_msgs/msg/Int8` `{data: 10}` | The inner-loop button is pressed in a pre-check |
| `/<vehicle>/inner_loop/ref/velocity` | `geometry_msgs/msg/Vector3` | 10 Hz while the inner-loop button is held, then one zero. `x` is the share of the maximum RPM (open loop) |
| `/<vehicle>/inner_loop/ref/attitude` | `geometry_msgs/msg/Vector3` | 10 Hz while the inner-loop button is held. `z` is the heading, degrees |
| `/<vehicle>/allocation/pre_check/rpm` | `farol2_interfaces/msg/ThrusterRPM` | 10 Hz while the propeller button is held in a pre-check, then one zero |
| `/<vehicle>/allocation/pre_check/control_surface_angle` | `farol2_interfaces/msg/ControlSurfaceAngle` | 10 Hz while the rudder button is held in a pre-check, then the measured angle once |
| `/<vehicle>/pause_status` | `std_msgs/msg/Bool` `{data: true}` | **Pause** |
| `/<vehicle>/addons/Mission_String` | `std_msgs/msg/String` (Ponte v3 text) | Mission tool **Upload & start**. The vehicle starts following immediately. |

## Services called

| Service (under `/<vehicle>/`) | Type | Called by | Feature |
| --- | --- | --- | --- |
| `waypoint/send_wp_standard` | `farol2_waypoint/srv/SendWpType1` | Browser | Go here (`x` = northing, `y` = easting, in the vehicle's UTM zone) |
| `unpause` | `std_srvs/srv/Trigger` | Browser | Unpause |
| `planning/dive_to_depth` | `farol2_planning/srv/DiveToDepth` | Browser | Dive |
| `planning/dive_to_altitude` | `farol2_planning/srv/DiveToAltitude` | Browser | Dive |
| `planning/surface` | `std_srvs/srv/Trigger` | Browser | Surface |
| `inner_loop/get_parameters` | `rcl_interfaces/srv/GetParameters` | Server | PID editor: read current gains |
| `inner_loop/change_pid_params` | `farol2_inner_loop/srv/ChangePidParams` | Server | PID editor: apply |
| `path_following/Start`, `path_following/Stop` | `std_srvs/srv/Trigger` | Server | Path following |
| `path_following/Set<Method>` | `std_srvs/srv/Trigger` | Server | Select a method, e.g. `SetIlos` |
| `path_following/UpdateGains` | `farol2_path_following/srv/UpdateGainsPF` | Server | Path-following gains |
| `path_following/ResetVT` | `farol2_path_following/srv/ResetVT` | Server | Reset virtual target |
| `ResetPath` | `farol2_planning/srv/ResetPath` | Server | CPF / Survey upload |
| `SpawnLinePath`, `SpawnArc2DPath` | `farol2_planning/srv/SpawnLine`, `SpawnArc2D` | Server | CPF / Survey upload |
| `SetConstVdVehicle` | `farol2_planning/srv/SetConstSpeed` | Server | CPF / Survey upload |
| `cpf/SetFleet` | `farol2_cpf/srv/SetFleet` | Server | Put the vehicle in a fleet, change the fleet's topology, or leave (empty name) |
| `cpf/Start`, `cpf/Stop` | `std_srvs/srv/Trigger` | Server | CPF start/stop |
| `cpf/get_parameters` | `rcl_interfaces/srv/GetParameters` | Server | Read CPF gains |
| `cpf/set_parameters_atomically` | `rcl_interfaces/srv/SetParametersAtomically` | Server | Tune CPF |

Service calls time out after 5 s.

## Conventions

- **Freshness:** navigation counts as Live for 5 s after it is *received*, by browser or server clock. The ROS header stamp, which may be simulation time, is not used for this.
- **Units:** angles in navigation and references are degrees, and heading is clockwise from north. Path-following debug angles arrive in radians and are converted for display.
- **Missing values:** `NaN`, `null` or `"NaN"` in floating-point fields mean "not available" and are shown as `–`. Malformed messages are rejected with a warning, and the last valid state is kept.
- **GNSS fix:** `NavigationState.gnss_fix_quality` holds a `GNSS_FIX_*` constant. It is optional: vehicles with an older farol2 are accepted without it. rosbridge must use the same `farol2_interfaces` version as the vehicle, or it can drop its navigation messages.
- **Altitude reference** means clearance above the seabed (`NavigationState.altimeter`), not WGS 84 altitude.
