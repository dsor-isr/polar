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
- Esri World Imagery satellite/aerial tiles through zoom 19, visible attribution, and a retry message for failed tile loads. Requires internet access. OpenLayers is open source; Esri imagery is a third-party service subject to its own terms. Detail and acquisition dates vary by location. Replaced the initial low-resolution Sentinel-2 mosaic because it enlarged level-14 tiles at closer zooms.
- WGS 84 latitude/longitude grid with adaptive spacing and labels on all four map edges.
- Cursor coordinates in decimal degrees and WGS 84 UTM meters, with automatic zone/hemisphere selection. Readout switches to map center when the cursor leaves or the map moves. Polar positions outside UTM coverage are explicitly unavailable.
- Wheel zoom, left- and middle-button drag panning, touch gestures, keyboard controls, and metric scale. The basemap information box, zoom buttons, numeric zoom indicator, and reset-to-Lisbon button were removed at the user's request. Imagery attribution remains visible.
- ROS navigation subscriptions are implemented; no vehicle command controls yet.

## Vehicles and telemetry

- Each discovered vehicle wraps a full `navigation: NavigationState | null` and `lastReceivedAtMs: number | null`, alongside Apollo ID/name/color and discovery state. `src/navigation.ts` mirrors the installed Farol2 NavigationState and validates incoming data. No sample vehicles are shipped in the application.
- Synthetic navigation is stored only in `tests/fixtures/vehicles.ts`. Browser UI tests inject it through a rosbridge-protocol WebSocket peer. Actual Farol2 heading/frame conventions still require confirmation against the live deployment.
- The map and telemetry window read directly from navigation. The floating window displays every NavigationState field, grouped into overview, position/vertical references, ground/water velocities, attitude/angular rates, current, actuators, and message/reception metadata. Content scrolls independently of the title/close controls. Control-surface angles retain message units because the installed message does not specify their unit. Vehicles without navigation stay in the list, have no map marker, and display a waiting message if selected.
- Named, colored arrow markers indicate heading. Click a marker or choose a vehicle from the keyboard-accessible list to select it and open/focus its telemetry window. A vehicle has at most one open telemetry window.
- Selected vehicle ID and the collection of open windows are separate React state. Each window tracks its vehicle ID, pin state, and stacking order. Interacting with a window brings it forward by changing z-index without remounting/reordering DOM nodes. Markers and telemetry update from received ROS navigation; trails are not implemented yet.
- Clicking empty map space closes all unpinned windows and clears the marker/list selection. Pinned windows remain until explicitly closed or unpinned and dismissed. Vehicle/window/list interactions, panning, and wheel/keyboard zoom do not dismiss windows. Pin/open state is session-only and clears on refresh or ROS endpoint changes.
- The sidebar is a sliding left overlay on desktop and mobile, intended for vehicles and future tools. A small edge handle shows » when tucked away and « when open; it follows the sidebar edge, replacing the former header Vehicles button. Toggling it covers/reveals the full-width map without changing map dimensions, camera, marker positions, or telemetry coordinates. The hidden sidebar is inert and excluded from accessibility navigation; the handle remains keyboard-accessible and transitions respect reduced-motion preferences.
- Telemetry floats over the map, initially staggered near the right edge, without shrinking it. Drag each title bar with a mouse/touch or focus it and use arrow keys. Drag its bottom grip to adjust height, or focus it and use up/down arrows. Movement and height are bounded to the map; resizing the browser keeps windows reachable. The sidebar can cover windows placed beneath it without repositioning them.
- Each vehicle's position and height are saved independently in localStorage (`apollo.telemetry-window.v2:<encoded vehicle ID>`) across closing/reopening and reloads. The legacy `apollo.telemetry-window.v1` preference seeds windows without their own layout. Invalid/unavailable storage falls back gracefully. Width resizing is not implemented.
- Header, list, markers, and telemetry report ROS connection and telemetry freshness.

## ROS integration

- One GCS rosbridge/rosapi instance on a shared ROS 2 domain, with unique vehicle namespaces. Simulation uses the same arrangement. Bridge launch/configuration belongs to the user's Farol2 deployment package.
- Discover `/<vehicle>/nav/filter/state` via `/rosapi/topics` every three seconds; accept only Farol2 NavigationState types. The namespace (e.g. `myellow0`) is the stable vehicle ID; colors are deterministic. Subscribe at up to 10 Hz, queue length 1, JSON encoding.
- `rosbridge.ts` owns only topic discovery/subscription protocol handling and reconnects; `useRosVehicles.ts` maintains React vehicle state. UI components read full messages directly, without a conversion framework.
- ROS is the only application mode and connects automatically on startup. `VITE_ROSBRIDGE_URL` overrides the default endpoint (page hostname, port 9090). There is no mode selector or fallback data; unavailable ROS leaves the vehicle list empty. UI endpoint changes clear the prior ROS vehicle set.
- Preserve last-known positions. Distinguish topic discovery, first valid message, fresh reception (5-second threshold), and connection loss/topic disappearance. No command readiness or operational state is inferred. Reception time is separate from message/simulation time.
- Validate complete messages and geographic ranges; reject malformed input while keeping the last valid state. Reconnect every two seconds after disconnection, rediscover and resubscribe. No commands are sent.
- Automated checks use a protocol-level WebSocket test peer, not a live ROS graph. Local inspection still found no rosbridge/rosapi installation; real deployment validation remains outstanding.

## Open decisions

Next priority is validating this integration against the user's Farol2 rosbridge deployment before adding trails. Local ROS 2 is Jazzy. Navigation topic naming/type and shared-domain deployment have been agreed; actual endpoint, publisher QoS, and heading/vertical conventions still need live confirmation.

- Live endpoint configuration, ROS QoS compatibility, and detailed units/frames.
- Mission tools, command semantics, readiness criteria, and operational confirmation requirements.

Do not invent operational contracts to fill these gaps.

## Reference

Legacy source is in `../ponte`. The initial investigation and useful legacy entry points are recorded in `../HANDOFF.md` relative to the Apollo root. This document is the maintained source for subsequent project decisions.
