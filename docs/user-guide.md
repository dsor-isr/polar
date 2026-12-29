# User guide

- [The screen](#the-screen)
- [Vehicles](#vehicles)
- [Telemetry windows](#telemetry-windows)
- [Commands](#commands)
- [Planning missions](#planning-missions)
- [Map tools and layers](#map-tools-and-layers)
- [Logbook](#logbook)
- [Keyboard shortcuts](#keyboard-shortcuts)

## The screen

- **Header:** the tools (Logbook, Mission, CPF, Survey, Measure, Tile, Clear all), the **ROS** badge and the fullscreen button. The badge is green when connected and amber otherwise; hover over it for details. Warnings appear next to it.
- **Sidebar:** click **»** on the left edge to open it. It holds the vehicle list, map layers and ⚙ Settings. It slides over the map, so the map never resizes.
- **Bottom bar:** cursor coordinates in lat/lon and UTM. When a simulator publishes `/simulation/stats`, a **SIM** readout shows the real-time factor, physics rate and render FPS.

To move around the map, drag with the left or middle mouse button and scroll to zoom. With the map focused, the arrow keys pan and `+` / `-` zoom.

## Vehicles

Vehicles appear automatically when their navigation topic is discovered on ROS. Polar ships no demo or fallback vehicles, so an empty list means nothing is publishing.

| Status | Meaning |
| --- | --- |
| Waiting | Topic found, but no valid message received yet |
| Live | Valid navigation received within the last 5 s |
| Stale | No update for over 5 s. The last position is kept. |
| Unavailable | Bridge disconnected or topic disappeared |

- **Select** a vehicle by clicking its marker or its name in the sidebar. Selecting from the sidebar also centres the map on it.
- **Trails** are recorded continuously, whether or not the vehicle is selected. **Hide trail** only hides the drawing. **Clear trail** deletes the history kept in this browser.
- **Colour:** the gear beside a vehicle's trail buttons opens Vehicle settings. The colour applies to its marker, trail and waypoint marker.

## Telemetry windows

Selecting a vehicle opens its telemetry window. Each vehicle has at most one.

- Clicking empty map space closes unpinned windows. **Pin** a window to keep it open, for example to compare vehicles.
- Drag the title bar to move a window and its edges to resize it. Positions are remembered per vehicle.
- **Ref** values (mint) show the latest controller reference beside the measured state. They show a dash after 5 s without updates.
- The network icon is green while that vehicle's navigation is Live.
- **GNSS fix** shows the quality of the position: `RTK fixed` is the best, then `RTK float`, `Differential` or `SBAS`, and `Standalone`. With `No fix` or `No GNSS data`, the position is the last known one or an estimate. A dash means that the vehicle's farol2 does not send it.

Use the **expand** button in the window's toolbar for more detail:

| Tab | Contents |
| --- | --- |
| Inner loops | Plots of state against reference for each controlled axis, plus controller modes. **Tune** opens the PID editor for that axis. |
| Path following | Cross-track error, along-track error, heading and path progress for the current or latest run, with Start/Stop, method selection and gain tuning |
| Navigation | Every field of the navigation message |
| Camera | Placeholder; not connected yet |
| Pre-checks | Test the rudder, the propellers, the inner loop and the lever takeover before a mission. Magicelectric only, see [below](#pre-checks) |

Plot history is collected by the GCS server, so it keeps recording when no window is open and every operator sees the same data. Click a plot's ⛶ button to inspect it: drag a box to zoom, Shift+drag or middle-drag to pan, scroll to zoom, and use **Back**, **Fit data** or **Reset view** to navigate. Press Escape to close.

## Commands

> [!IMPORTANT]
> A success message means rosbridge or the vehicle's service **accepted** the request, not that the vehicle has done it. Polar never retries or replays a command after a timeout or reconnect, because the first request may already have been executed.

| Command | How | Requires |
| --- | --- | --- |
| **Go here** | Select a vehicle, right-click the map | ROS connected, Live navigation |
| **Stop** | Stop button in the telemetry toolbar. Sends one idle request (`mission_status = 0`). | ROS connected. Works with stale navigation. |
| **Pause** | Pause button in the telemetry toolbar. Brings the motors to zero, but **does not stop the mission**. | ROS connected, and a vehicle that can pause |
| **Unpause** | Replaces Pause while the vehicle is paused. Put the throttle levers at zero, then confirm. The vehicle refuses if a lever is not at zero, and continues an active mission at once. | ROS connected, and a vehicle that can pause |
| **Dive** | Dive button in the telemetry toolbar. Choose a depth or altitude, then **hold** the confirm button for 2 s. | ROS connected, Live navigation, recent vertical-manager status |
| **Surface** | Replaces Dive while a dive is active. Returns to zero depth; horizontal motion continues. | ROS connected |
| **PID tuning** | Expanded → Inner loops → **Tune** | GCS server connected. Changes last until the inner-loop node restarts and are not saved to YAML. |
| **Path following** | Expanded → Path following | Change the method only when PF is not running; tune gains only while it runs |

### Pre-checks

For the magicelectric, moored, with the propellers and rudder clear and someone at the levers. Needs a Farol2 with the pre-check mode.

1. Put the levers at zero and **Unpause**.
2. **Start pre-check**. No mission may be active. The rudder can nudge towards the centre.
3. Choose a rudder angle (±30°) or a propeller speed (±1000 RPM, both propellers or one), then **hold the button** with mouse, touch, Space or Enter. Letting go stops it: the propellers go to zero at 220 RPM per second, and the rudder stays where it is.
4. **Inner loop** tests the same chain as a mission: choose a surge and a heading change, then hold the button. Surge is a share of the maximum RPM (15% is 330 RPM), not a speed. The heading target is the heading when you pressed plus the change, and about 5° already asks for full rudder. Moored, the boat cannot reach the target, so *The boat turns to the new heading* only passes under way, and the heading integral grows while you hold. Wait 3 s between tries so that it starts from zero. This needs the inner loop in open-loop surge mode, its default on this vehicle.
5. Move a lever: **Who has control** must change to *Levers*. Put it back to zero and unpause to hand control back. After a takeover nothing moves until you press the button again, even if you kept holding it.

The checks tick themselves from the sensors. The rudder direction, and which lever you moved, are yours to confirm.

**End pre-check**, **Stop**, Escape, changing tab, closing or hiding Polar, or starting a mission all end it. If the connection drops, the propellers go to zero and the rudder motor stops on their own. From 660 RPM that takes about 4 s. During the inner-loop test it takes about 5 s, and the rudder motor stays on, as in a mission, until you reconnect and press **Stop** or someone takes a lever. So the levers remain the emergency stop.

The last accepted waypoint is drawn as a cross in the vehicle's colour.

> [!NOTE]
> The current Farol2 standard waypoint controller drives at a fixed 0.3 m/s, even inside the arrival radius.

> [!NOTE]
> Vehicles that can pause, such as `magicelectric`, start paused, and pause again when someone takes a throttle lever. The driver only reports changes, so **Motor control** shows `Unknown` after Polar connects, and can be outdated after the drivers restart. While it is not `Unpaused`, the button opens a dialog that offers both Pause and Unpause.

The camera button is not functional yet.

## Planning missions

There are three planners, and only one can be open at a time. Designs save automatically in the browser, and opening or editing a planner never sends anything to a vehicle. Only the explicit upload and start buttons do.

### Mission (single vehicle)

Click **Mission**. Choose a preset (lawnmower, inverted lawnmower, racetrack, circle, star, figure-eight), or use **Draw path** to click out legs; hold Shift to bend a leg into an arc. Drag the box to move the mission, the square handles to resize it and the round handle to rotate it. Hold Shift to snap to 10 m and 5°. **Configure** sets dimensions and speeds, and **Edit points** lets you move individual endpoints.

- **Save Polar** / **Import**: Polar JSON files. **Export mission text**: legacy Ponte format. See [Mission files](mission-files.md).
- **Upload & start**: pick a **Target vehicle**. This publishes the mission on `/<vehicle>/addons/Mission_String` and the vehicle starts following it at once. It requires Live navigation in the same UTM zone. POINT tasks and formations cannot be uploaded.

### CPF (cooperative fleet)

Click **CPF** to plan one reference path that is automatically offset for each selected vehicle.

1. Pick a preset or saved route, then set its size, heading, speed and vehicle **spacing**.
2. Select vehicles and drag them to reorder lanes. **Place at vehicles** moves the reference to the fleet.
3. Check the **Fleet name**. Polar suggests the fleet the selected vehicles are already in, or the first free `fleet1`, `fleet2`, …; you can type your own, such as `medusas`.
4. **Upload fleet** puts the selected vehicles in that fleet and sends each one its path. Vehicles must be Idle or in Waypoint mode.
5. **Start fleet** starts path following on every vehicle, then CPF. **Stop fleet** stops both; the vehicles stay in their fleet.

Each vehicle's row shows its fleet. On upload, vehicles that were in the fleet but are no longer selected leave it, and so does the rest of any other fleet a selected vehicle came from. A fleet can't change while its mission runs: stop it first.

**Tune CPF** edits the coordination gains live. The advanced section has the topology table: each vehicle uses the progress of the vehicles checked in its row, all of them by default. **Apply topology** sends it, also mid-mission. Per-vehicle start/stop is there too. **Save JSON** / **Load JSON** keep a fleet plan as a file, without the fleet name or topology.

### Survey (single vehicle or fleet)

**Survey** combines both workflows and manages a workspace of named surveys. It works in three steps:

1. **Design**: choose a pattern, size, heading and speed, or import an existing route. Ctrl+R rotates the survey 90° and Ctrl+M mirrors it.
2. **Vehicles**: assign 1–16 vehicles. One vehicle follows the path as designed; several get CPF lanes.
3. **Launch**: review readiness, upload the paths, then **Start survey**.

Use the toolbar to save or load the whole workspace, or to import, save, duplicate and delete single surveys.

## Map tools and layers

- **Measure:** drag on the map to read distance (m) and bearing (° clockwise from north). Hold Shift to snap to 45°.
- **Tile** (Alt+Shift+T): rearranges open windows. Planners go to the left, telemetry to the right.
- **Clear all:** clears every trail and waypoint cross and removes Stale/Unavailable vehicles. It sends nothing to vehicles. Live vehicles stay and start new trails.

Map layers are in the sidebar. Your choices are remembered in this browser.

| Layer | Notes |
| --- | --- |
| Base map | Esri satellite (default), OpenStreetMap or OpenStreetMap Dark |
| EMODnet bathymetry | Coloured seabed relief with adjustable opacity. For visual reference only, not for reading depths. |
| EXPO bathymetry | Bundled 0.5 m survey of Doca dos Olivais. **Zoom to survey** jumps to it. The vertical datum is unknown. |
| OpenSeaMap | Seamark tiles (image only) |
| Overpass | Clickable nautical objects from OpenStreetMap. Zoom in to level 11 or closer. The default server covers Europe only. |

All layers except EXPO need internet access.

## Logbook

**Logbook** opens a shared notebook for field trials. Everyone using the same Polar address sees the same logbooks, and open windows refresh every 2 s.

1. **New logbook**: name the trial and optionally its location.
2. Enter your name, write a note and press **Add entry** (Ctrl+Enter). Entries get a server timestamp.
3. Search, edit or delete entries. Earlier versions are kept in the saved file. **Export text** downloads a readable copy.

**Detach** moves the logbook into its own tab, and you can also open `/logbook` directly. If two people edit the same entry, the second save is refused and nothing is overwritten. Unsaved drafts survive a page reload.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| Arrows, `+` / `-` | Pan and zoom the focused map |
| Escape | Close the current tool, menu or dialog. Collapses an expanded telemetry window. |
| Alt+Shift+T | Tile windows |
| Shift (while dragging) | Snap: Measure 45°, Mission 10 m / 5°, Survey rotation 45° |
| Delete | Delete the selected mission or survey |
| Ctrl+R / Ctrl+M | Survey: rotate 90° / mirror |
| Ctrl+Enter | Logbook: add entry |
| Arrows on a focused title bar | Move a window |
