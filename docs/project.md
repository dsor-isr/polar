# Apollo project context

## Goal

Build a modern marine robotics ground control station to replace Ponte. Apollo now uses ROS exclusively; synthetic data is restricted to automated test fixtures. Preserve legacy Ponte as a reference; its layout and behavior are not requirements by default.

## Agreed direction

- React + TypeScript + Vite for the application. The initial map screen is implemented.
- ROS 2 communication through a rosbridge WebSocket adapter, separate from UI/domain state.
- Show available vehicles automatically, with minimal operator setup. Infer identity and provide sensible images/colors rather than requiring manual setup for every vehicle.
- Keep discovered vehicles, fresh telemetry, and command readiness distinct. Preserve last-known positions with visible stale status. Do not replay old commands after reconnecting.
- Keep agent instructions concise and maintain project decisions here.

## Architecture constraints

- Separate UI components, vehicle/mission state, and ROS communication.
- Keep ROS topics, message parsing, and connection handling out of presentation components.
- Resolve unknown ROS or vehicle semantics before implementing dependent operational behavior.
- When a legacy feature is requested, inspect the relevant implementation, explain its behavior, and reimplement it in Apollo's architecture. Do not copy legacy behavior by default.

## Implemented map foundation

- OpenLayers 2D map, initially centered on Lisbon, with a north-up Web Mercator view.
- Esri World Imagery satellite/aerial tiles through zoom 19, with view zoom through 24 enlarging those tiles for closer inspection of vehicle/waypoint separation, visible attribution, and a retry message for failed tile loads. Requires internet access. OpenLayers is open source; Esri imagery is a third-party service subject to its own terms. Detail and acquisition dates vary by location. Replaced the initial low-resolution Sentinel-2 mosaic because it enlarged level-14 tiles at closer zooms.
- WGS 84 latitude/longitude grid with adaptive spacing and labels on all four map edges.
- Cursor coordinates in decimal degrees and WGS 84 UTM meters, with automatic zone/hemisphere selection. Readout switches to map center when the cursor leaves or the map moves. Polar positions outside UTM coverage are explicitly unavailable.
- Wheel zoom, left- and middle-button drag panning, touch gestures, keyboard controls, and metric scale. The basemap information box, zoom buttons, numeric zoom indicator, and reset-to-Lisbon button were removed at the user's request. Imagery attribution remains visible.
- ROS navigation subscriptions and selected-vehicle “Go here” waypoint commands are implemented.

## Vehicles and telemetry

- Each discovered vehicle wraps a full `navigation: NavigationState | null` and `lastReceivedAtMs: number | null`, alongside Apollo ID/name/color and discovery state. `src/navigation.ts` mirrors the installed Farol2 NavigationState and validates incoming data. No sample vehicles are shipped in the application.
- Synthetic navigation is stored only in `tests/fixtures/vehicles.ts`. Browser UI tests inject it through a rosbridge-protocol WebSocket peer. Actual Farol2 heading/frame conventions still require confirmation against the live deployment.
- The map and telemetry window read directly from navigation. The floating window displays every NavigationState field, grouped into overview, position/vertical references, ground/water velocities, attitude/angular rates, current, actuators, and message/reception metadata. Content scrolls independently of the title/close controls. Control-surface angles retain message units because the installed message does not specify their unit. Vehicles without navigation stay in the list, have no map marker, and display a waiting message if selected.
- Named, colored arrow markers indicate heading. Click a marker or choose a vehicle from the keyboard-accessible list to select it and open/focus its telemetry window. A vehicle has at most one open telemetry window.
- Selected vehicle ID and the collection of open windows are separate React state. Each window tracks its vehicle ID, pin state, and stacking order. Interacting with a window brings it forward by changing z-index without remounting/reordering DOM nodes. Markers, telemetry, and trails update from received ROS navigation.
- Clicking empty map space closes all unpinned windows and clears the marker/list selection. Pinned windows remain until explicitly closed or unpinned and dismissed. Vehicle/window/list interactions, panning, and wheel/keyboard zoom do not dismiss windows. Pin/open state is session-only and clears on refresh or ROS endpoint changes.
- The sidebar is a sliding left overlay on desktop and mobile, intended for vehicles and future tools. A small edge handle shows » when tucked away and « when open; it follows the sidebar edge, replacing the former header Vehicles button. Toggling it covers/reveals the full-width map without changing map dimensions, camera, marker positions, or telemetry coordinates. The hidden sidebar is inert and excluded from accessibility navigation; the handle remains keyboard-accessible and transitions respect reduced-motion preferences.
- Telemetry floats over the map, initially staggered near the right edge, without shrinking it. Drag each title bar with a mouse/touch or focus it and use arrow keys. Drag its bottom grip to adjust height, or focus it and use up/down arrows. Movement and height are bounded to the map; resizing the browser keeps windows reachable. The sidebar can cover windows placed beneath it without repositioning them.
- Each vehicle's position and height are saved independently in localStorage (`apollo.telemetry-window.v2:<encoded vehicle ID>`) across closing/reopening and reloads. The legacy `apollo.telemetry-window.v1` preference seeds windows without their own layout. Invalid/unavailable storage falls back gracefully. Width resizing is not implemented.
- Header, list, markers, and telemetry report ROS connection and telemetry freshness.

## ROS integration

- One GCS rosbridge/rosapi instance on a shared ROS 2 domain, with unique vehicle namespaces. Simulation uses the same arrangement. Bridge launch/configuration belongs to the user's Farol2 deployment package.
- Discover `/<vehicle>/nav/filter/state` via `/rosapi/topics` every three seconds; accept only Farol2 NavigationState types. The namespace (e.g. `myellow0`) is the stable vehicle ID; colors are deterministic. Subscribe at up to 10 Hz, queue length 1, JSON encoding.
- `rosbridge.ts` owns topic discovery/subscriptions, correlated waypoint service calls, and reconnects; `useRosVehicles.ts` maintains React vehicle state. UI components read full messages directly, without a conversion framework.
- ROS is the only application mode and connects automatically on startup. `VITE_ROSBRIDGE_URL` overrides the default endpoint (page hostname, port 9090). There is no mode selector or fallback data; unavailable ROS leaves the vehicle list empty. UI endpoint changes clear the prior ROS vehicle set.
- Preserve last-known positions. Distinguish topic discovery, first valid message, fresh reception (5-second threshold), and connection loss/topic disappearance. No command readiness or operational state is inferred. Reception time is separate from message/simulation time.
- Validate complete messages and geographic ranges; reject malformed input while keeping the last valid state. Reconnect every two seconds after disconnection, rediscover and resubscribe. Waypoint commands are sent only after an explicit menu action and are never queued or retried.
- Automated checks use a protocol-level WebSocket test peer, not a live ROS graph. Local inspection still found no rosbridge/rosapi installation; real deployment validation remains outstanding.

## Vehicle trails

- Record timestamped position/depth/altitude/frame/datum samples from the existing navigation subscription, independent of selection and telemetry/sidebar visibility. Sample at up to 2 Hz and skip identical 3D positions. Render same-color OpenLayers vector segments below markers.
- Separate segments across disconnection, missing topics, over five seconds without valid messages, frame/datum changes, dateline crossings, and confirmed simulation-clock resets. Ignore out-of-order packets; a backwards jump over one second needs two increasing older-epoch messages to confirm a reset. Zero timestamps use reception-time sampling.
- Hide/show changes drawing only; clear discards that vehicle's retained history and starts fresh on the next navigation update. Keep the sidebar minimal: show only Hide/Show and Clear trail buttons, without point counts, retention summaries, or discarded-point text.
- Keep at most 3,600 points per vehicle by default (30 minutes at continuous 2 Hz, not a time-based one-hour limit). The sidebar’s gear button opens a settings dialog for the ROS WebSocket address and trail buffer size (100–100000 points per vehicle). Browser settings persist in localStorage and override environment defaults. Buffer changes apply immediately without reconnecting, trimming oldest points if necessary; endpoint changes reconnect and use that endpoint’s separate trail history. `VITE_TRAIL_MAX_POINTS` supplies the initial buffer default. Discard oldest points when the buffer fills; retain discarded counts internally; this is bounded display history, not a mission archive.
- Persist snapshots in IndexedDB (`apollo-trails`), scoped by normalized rosbridge URL and vehicle ID. Restore history when a vehicle is discovered and begin a new segment. Batch writes every two seconds and attempt extra flushes on page hide/connection cleanup; abrupt termination may lose recent unsaved points. Report storage failures while continuing in memory. Protect incoming samples and explicit clears from asynchronous restore races.
- `trails.ts` contains sampling/segmentation logic; `trailStorage.ts` handles persistence; `VehicleTrail.tsx` owns the vector layer. No ROS history service is implemented, so positions from before Apollo recorded them are unavailable.

## Map tools

- Header Tools group starts with a labeled ruler/Measure toggle; add future tools here without copying Ponte’s full toolbar.
- Ported ruler interaction from `ponte/scripts/Medusa_MOOS_ROS.js`: hold left mouse button and drag to draw a green segment with circular endpoints, distance (meters, one decimal), and clockwise-from-north bearing (degrees, one decimal) near the endpoint. Release clears the temporary measurement while leaving Measure enabled. Shift snaps the map direction to 45° steps and updates on key press/release. Escape exits; disabling the toggle, pointer cancellation/capture loss, or window blur clears the measurement.
- Distance uses OpenLayers spherical ground distance between endpoints rather than Web Mercator map meters. Bearing follows the north-up map direction (rhumb bearing), matching Ponte’s compass convention; it is not an initial great-circle bearing. Snapping preserves map-plane length and recomputes ground distance from the snapped endpoint. No terrain/vertical distance or automatic cross-track calculation.
- Left drag measures instead of panning/selection; middle drag and wheel zoom remain available. Pointer capture keeps release handling reliable outside the map. Measuring can start over a vehicle marker without changing selection/telemetry. Right-click commands are suppressed while Measure is enabled. Existing controls resume when disabled. No ROS dependency or publishing.
- `measurement.ts` holds distance/direction calculations; `MeasureTool.tsx` owns the temporary pointer interaction and SVG drawing. Ruler geometry updates with map rendering and labels remain inside the map edges.

## Map commands

- Right-click the map with a selected vehicle to open a compact menu. “Go here” is enabled with connected ROS, a discovered vehicle, and navigation received within five seconds. These are communication prerequisites, not inferred arming/controller readiness. Recheck immediately before sending. “Point” appears below “Go here” and remains disabled, as does “Course line,” per the user’s revised scope.
- Convert the clicked WGS 84 coordinate to the vehicle’s reported UTM zone and hemisphere, rather than independently choosing the target’s natural zone. Call `/<vehicle>/waypoint/send_wp_standard` (`farol2_waypoint/srv/SendWpType1`) with `x=northing`, `y=easting`, `yaw=0` (unused by standard waypoint). The controller starts its timer and publishes mission status 4 itself; Apollo does not publish additional mission or heading references.
- Each vehicle’s latest accepted waypoint is shown as a cross in its vehicle color without a visible text label (the accessible vehicle name remains). Update only after service acceptance; pending/rejected/unknown commands retain the previous accepted marker. Markers stay anchored while panning/zooming and survive selection changes, telemetry dismissal, and automatic reconnects. They are session-only, clear on endpoint changes/manual reconnect/reload, and represent Apollo’s last accepted request rather than authoritative mission state or arrival detection.
- Show pending, accepted, rejected, transport-error, and timeout results. Acceptance requires a valid response with `success=true`; it does not mean the target was reached. Prevent duplicate submissions while awaiting acknowledgement. Timeout/disconnection means the command may already have executed; never replay it on reconnect. Changing endpoints invalidates old command feedback.
- Menu closes on outside pointer press, Escape, map movement, resize, selection change, or execution. Right-click preserves selection and telemetry. Empty left clicks retain the existing selection/window dismissal behavior.
- Legacy references: `ponte/scripts/fast_menu.js` and `Medusa_MOOS_ROS.js` send a PointStamped through the console bridge. Farol2 `console_server.py` swaps legacy easting/northing into service x/y; Apollo calls the service directly. In this legacy checkout “Point” copies coordinates, rather than sending heading.
- Farol2 inspection found `farol2_waypoint/src/wp_standard.cpp` hardcoding `setSurgeOut(0.3)` even inside the arrival radius. This backend behavior is unchanged and was reported to the user; waypoint acceptance must not be presented as arrival/stop. Heading references use a topic with a timeout, not a heading service; Point is deferred.
- `vehicleCommands.ts` owns coordinate conversion, `rosbridge.ts` owns request IDs/response correlation and failure handling, `useRosVehicles.ts` owns sending and feedback, and `MapCommandMenu.tsx` presents the menu. Automated command checks use a controlled rosbridge peer; no live vehicle commands are sent during verification.

## Open decisions

Continue iterating on live Farol2 behavior and trajectory display. Local ROS 2 is Jazzy. Navigation topic naming/type and shared-domain deployment have been agreed; actual endpoint, publisher QoS, and heading/vertical conventions still need deployment confirmation.

- Live endpoint configuration, ROS QoS compatibility, and detailed units/frames.
- Mission tools, command semantics, readiness criteria, and operational confirmation requirements.

Do not invent operational contracts to fill these gaps.

## Reference

Legacy source is in `../ponte`. The initial investigation and useful legacy entry points are recorded in `../HANDOFF.md` relative to the Apollo root. This document is the maintained source for subsequent project decisions.
