# Apollo

Marine robotics ground control station with a satellite map, coordinate grid, floating telemetry, and automatic Farol2 vehicle discovery through rosbridge. ROS is the only data source; Apollo connects automatically on startup.

## Develop

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. The initial view is Lisbon. Drag with the left or middle mouse button to pan; scroll to zoom. Keyboard users can focus the map and use arrow keys to pan and `+` / `-` to zoom.

The left sidebar starts tucked away. Click the small **»** handle on the left edge to slide it over the map; **«** on its exposed edge tucks it away again. The handle stays available and supports keyboard activation. The sidebar currently contains vehicles and can hold additional tools later. Closing it reveals the map beneath; toggling it never changes the map size, view, or telemetry-window positions. The same overlay layout is used on small screens. Clicking a map marker or vehicle name opens that vehicle's floating telemetry window, or brings its existing window to the front. Each vehicle has at most one window. Click empty map space to dismiss unpinned windows; use a window's pin button to keep it open. Pin several windows to compare vehicles, then drag their title bars to arrange them. Each has its own × close button. Map panning and wheel/keyboard zoom do not dismiss windows. Arrow markers point along the heading. Vehicles appear only when their navigation topics are discovered; there are no built-in samples or fallback vehicles.

## Verify

```sh
npm run build
npm test
npm run test:e2e
```

Browser tests use `/usr/bin/chromium`. Set `CHROMIUM_PATH` if Chromium is installed elsewhere. They check actual satellite tile loading, both drag buttons, wheel zoom, coordinates, small screens, and failed tile requests. They require internet access for imagery.

## ROS connection

Run one rosbridge instance with rosapi on the GCS computer, in the same reachable ROS 2 domain as the vehicle stacks. Its environment must have `farol2_interfaces` sourced. Farol2's deployment package is responsible for launching the bridge; Apollo does not install or start ROS nodes.

1. Open Apollo. It connects automatically to rosbridge at the page hostname on port 9090.
2. If needed, enter `ws://<gcs-host>:9090` in **Rosbridge URL** and press **Connect**. HTTPS deployments require a working `wss://` endpoint.
3. Open the sidebar using **»** to view vehicles. Apollo calls `/rosapi/topics` every three seconds and subscribes to `/<vehicle_name><vehicle_id>/nav/filter/state` with type `farol2_interfaces/msg/NavigationState` (short type spelling is also recognized). For example, `/myellow0/nav/filter/state` appears as `myellow0`.
4. Select a vehicle to inspect all navigation values. Selecting a ROS vehicle from the list centers the map on its latest position.

Copy `.env.example` to `.env.local` and set `VITE_ROSBRIDGE_URL` to override the default endpoint. Restart Vite after changing environment files. These browser-visible settings must not contain secrets. Apollo always uses ROS; if no bridge or vehicle topics are available, the vehicle list remains empty and connection status is shown.

Navigation messages are validated before being stored. **Waiting** means a matching topic exists but no valid message has arrived. **Live** means valid data was received within five seconds. **Stale** preserves the last position after five seconds without updates. **Unavailable** means the bridge is disconnected or the topic disappeared from discovery. Freshness uses browser reception time, separately from the ROS message timestamp (which may use simulation time). Last-known vehicles remain listed on disappearance/disconnection. No command readiness is inferred.

Subscriptions are limited to ten updates per second with a one-message queue. Apollo reconnects after two seconds and recreates subscriptions; changing endpoints cleans up the previous connection. Discovery failures, invalid navigation, and bridge errors are surfaced in the header. No vehicle commands are published.

If topics appear but never produce valid data, inspect the reported warning, the complete message shape, ROS subscriber QoS compatibility, and bridge topic filters. Heading currently assumes degrees clockwise from north; confirm the publisher's convention during live validation.

ROS browser tests use a controlled rosbridge-protocol WebSocket peer. They exercise discovery, updates, staleness, topic removal, and reconnection; they do not validate a live DDS/rosbridge deployment.

## Map data

[OpenLayers](https://openlayers.org/) is the open-source map library. Satellite/aerial imagery comes from [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9), a third-party service with its own usage terms, not an openly licensed dataset. Attribution stays visible on the map. This is reference imagery, not a live feed; resolution and acquisition dates vary by location. Both the source and view support zoom through level 19, requesting finer tiles as you zoom instead of enlarging level-14 tiles.

The grid uses WGS 84 latitude/longitude; UTM coordinates use WGS 84 and identify zone and hemisphere (`29N` means zone 29, northern hemisphere). UTM is unavailable outside 80°S–84°N. Displayed decimal precision does not imply survey-grade imagery accuracy.

See [project context](docs/project.md) for requirements and remaining decisions.

## Vehicle data

`src/navigation.ts` defines and validates the full Farol2 `NavigationState` structure, keeping ROS names and units. Each vehicle contains `navigation` plus Apollo's identity/display fields, reception time, and discovery state. `src/rosbridge.ts` handles WebSocket protocol operations; `src/useRosVehicles.ts` keeps received vehicles in React state. Synthetic navigation fixtures exist only under `tests/fixtures/`; browser UI tests supply them through a controlled rosbridge WebSocket peer, not through an application mode.

The marker reads position and yaw directly from `vehicle.navigation`. The floating telemetry window displays all navigation fields in labeled groups, including vectors, actuator arrays, coordinate references, and timestamps. Scroll its contents to inspect every group; the title bar and close button stay visible. Control-surface angles are shown in message units pending confirmation of their units. `navigation: null` means no data has arrived, not a position or speed of zero.

Drag the telemetry window's bottom grip to make it taller or shorter. You can also focus the grip and use up/down arrows. Resizing stays within the map and leaves its position and width unchanged.

Each vehicle's telemetry window remembers its own height and map-relative position across closing/reopening and page reloads using browser localStorage. Saved positions are adjusted to remain reachable when the map size changes. Legacy single-window preferences are used as a starting layout when a vehicle has no saved layout. Pin/open state lasts for the current session and is reset by closing a window, refreshing, or changing ROS endpoints. You can focus the title bar and move with arrow keys; interacting with a window brings it forward. The map uses wheel/touch/keyboard controls; the basemap info box, zoom buttons, and reset-view button have been removed.
