# Polar

**Platform for Operations and Logistics of Autonomous Robots**

The project directory is now `polar/`. Stop any development server still running from the previous directory, then start it from this folder. Keep the same browser address and port to retain access to that origin's saved data.

Marine robotics ground control station with a satellite map, coordinate grid, floating telemetry, and automatic Farol2 vehicle discovery through rosbridge. ROS is the only data source; Polar connects automatically on startup.

## Develop

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. The initial view is Lisbon. Drag with the left or middle mouse button to pan; scroll to zoom. Keyboard users can focus the map and use arrow keys to pan and `+` / `-` to zoom.

To start Polar **and a local rosbridge/rosapi together in one terminal**, use:

```sh
npm run dev:ros
```

Run this from a shell with ROS and your Farol2 workspace sourced, using the same ROS domain as the vehicles. It requires `rosbridge_server`, `rosapi`, and `farol2_interfaces`. Open the URL printed by Vite; Ctrl+C stops both services, and either service exiting stops the other. Stop any manually launched bridge first. This launches the local bridge on its default port 9090; Polar's ROS URL must point there (saved browser settings take precedence). Vite options can be forwarded, for example `npm run dev:ros -- --open`. Use `npm run dev` alone when the bridge is managed elsewhere.

The left sidebar starts tucked away. Click the small **»** handle on the left edge to slide it over the map; **«** on its exposed edge tucks it away again. The handle stays available and supports keyboard activation. The sidebar contains vehicles and map layers. Closing it reveals the map beneath; toggling it never changes the map size, view, or telemetry-window positions. The same overlay layout is used on small screens. Clicking a map marker or vehicle name opens that vehicle's floating telemetry window, or brings its existing window to the front. Each vehicle has at most one window. Click empty map space to dismiss unpinned windows; use a window's pin button to keep it open. Pin several windows to compare vehicles, then drag their title bars to arrange them. Each has its own × close button. Map panning and wheel/keyboard zoom do not dismiss windows. Arrow markers point along the heading. Vehicles appear only when their navigation topics are discovered; there are no built-in samples or fallback vehicles.

The top-right fullscreen button expands the entire interface. Click it again to exit. On browsers supporting fullscreen keyboard lock, a normal Escape press closes tools and menus while keeping fullscreen active; the browser may still offer a long Escape press to exit. Older browsers may continue to exit fullscreen on Escape. The **ROS** box immediately to its left is green when connected and amber while connecting, disconnected, or in an error state; hover for the full status. Screen readers receive the full status as well. Connection warnings remain visible beside these controls.

## Map layers

Enable **EXPO bathymetry** to show the bundled 0.5 m EXPO survey GeoTIFF. **Zoom to survey** takes you to its coverage at Doca dos Olivais. The checkbox persists in this browser. Colours represent the original survey Z values (−2.66 to +0.86 m); gaps are transparent. Horizontal coordinates assume WGS84 / UTM 29N, and the vertical reference is unknown, so check alignment before relying on the survey. The GeoTIFF is local and works independently of ROS and the external bathymetry service.

In the sidebar’s **Map layers** section, choose **Satellite**, **OpenStreetMap**, or **OpenStreetMap (Dark)** from **Base map**. Satellite is the initial default; your choice persists in this browser. Switching changes only the background tiles, preserving position, zoom, overlay choices, missions, vehicles, and telemetry. OpenStreetMap displays the standard street map with roads, place names, and land features. The dark option recolours the same OpenStreetMap tiles while keeping overlays and vehicle colours unchanged; it needs no additional service or API key. All base maps use source tiles through zoom 19 and enlarge them at closer zooms. The active map’s attribution and any tile-error message follow the selected source, with a retry button for failures.

Enable **EMODnet bathymetry** to overlay colored seabed relief, then adjust **Bathymetry opacity** to blend it with the chosen base map. Missions, trails, and vehicle markers remain above the layers. The toggle and opacity persist in this browser; closing the sidebar leaves the layer enabled. Bathymetry starts disabled and works independently of the ROS connection.

The layer uses EMODnet’s public WMS (`emodnet:mean_multicolour`) and requires internet access. Coverage and detail depend on the underlying regional data; zooming farther enlarges the imagery without adding seabed detail. This is a visual overlay, not a depth-query tool or nautical chart. Data attribution appears on the map when enabled. See [EMODnet Bathymetry](https://emodnet.ec.europa.eu/en/bathymetry) and the [official service documentation](https://emodnet.ec.europa.eu/en/emodnet-web-service-documentation).

Two independent nautical overlays let you compare approaches:

- **OpenSeaMap** draws the provider’s transparent seamark image tiles, with its existing chart symbols. It is a visual layer; the symbols in these images are not individually clickable. Source tiles stop at zoom 18 and enlarge at closer zooms.
- **Overpass** fetches nautical objects directly from OpenStreetMap data and draws Polar’s own simplified symbols for buoys, beacons, lights, harbours/marinas, hazards, and other seamark types. Unnamed objects are included. Click a symbol to see its coordinates and all returned tags, or use **Inspect markers** and its Marker selector for keyboard browsing. Opening information tucks the sidebar away to reveal the popup. Escape, the close button, an empty map click, or moving the map closes the popup. Nautical clicks preserve selected vehicles and telemetry; Measure and Mission interactions take priority. Ways and relations are displayed at representative centers, rather than as full lines/areas. These comparison symbols do not reproduce all chart conventions.

Both start disabled, remember their toggles, and work without ROS. You can enable both together, though switching between them makes comparison easier. The chosen base map and bathymetry remain beneath them; missions, trails, and vehicle overlays stay above.

Overpass queries begin after map movement stops, from zoom 11 onward and for views no larger than 150 km per side. A 20% margin and a six-area, 15-minute session cache reduce repeat requests. Broad views ask you to zoom in. Loading errors and incomplete/oversized results show a retry action instead of reporting an empty area. The default endpoint, `https://ovp.dresel.systems/api/interpreter`, **covers Europe**; this is stated in the layer menu. Set `VITE_OVERPASS_URL` in `.env.local` to use another compatible endpoint and restart Vite. Public API availability and update timing vary; the OpenSeaMap tiles and Overpass objects need not match exactly.

## Verify

```sh
npm run build
npm test
npm run test:e2e
```

Browser tests use `/usr/bin/chromium`. Set `CHROMIUM_PATH` if Chromium is installed elsewhere. They check actual satellite tile loading, both drag buttons, wheel zoom, coordinates, small screens, and failed tile requests. They require internet access for imagery.

Map-layer interaction and failure tests use controlled tiles. Run `LIVE_EMODNET=1 npm run test:e2e -- tests/browser/mapLayers.spec.ts --grep 'live EMODnet'` to also verify the external bathymetry service in Chromium.

Run `LIVE_NAUTICAL=1 npm run test:e2e -- tests/browser/nauticalLayers.spec.ts --grep 'live nautical'` to check both external nautical services. Normal nautical tests use controlled tiles and object responses, including unnamed markers, caching, cancellation, failure/retry, and independent saved toggles.

Run `LIVE_OSM=1 npm run test:e2e -- tests/browser/baseMap.spec.ts --grep 'live OpenStreetMap'` to verify the actual OpenStreetMap base tiles. The public OSM service uses normal browser caching and visible attribution, without prefetch or offline downloads; see the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/).

**Clear all**, to the right of Measure, clears all current vehicle trails (including saved history) and waypoint markers, and removes stale/unavailable vehicles and their telemetry windows. Cleared vehicles return when they send fresh navigation; live vehicles continue recording new trails. Mission designs are retained. This clears Polar’s display/history; it does not send vehicle commands or cancel a vehicle’s active waypoint.

## ROS connection

When the simulator publishes `/simulation/stats`, a muted **SIM** readout appears on the right of the bottom bar with real-time factor, physics Hz, and camera rendering FPS. It uses the simulator's reported measurements; updates older than five seconds show dashes. The readout is hidden when no simulation sample is available.

Run one rosbridge instance with rosapi on the GCS computer, in the same reachable ROS 2 domain as the vehicle stacks. Its environment must have `farol2_interfaces` sourced. `npm run dev:ros` can launch the installed bridge for local development; deployed bridges remain managed by Farol2's deployment package. Polar does not install ROS packages.

1. Open Polar. It connects automatically to rosbridge at the page hostname on port 9090.
2. If needed, open the sidebar’s **⚙ Settings**, enter `ws://<gcs-host>:9090` in **Rosbridge URL**, and press **Save settings**. HTTPS deployments require a working `wss://` endpoint.
3. Open the sidebar using **»** to view vehicles. Polar calls `/rosapi/topics` every three seconds and subscribes to `/<vehicle_name><vehicle_id>/nav/filter/state` with type `farol2_interfaces/msg/NavigationState` (short type spelling is also recognized). For example, `/myellow0/nav/filter/state` appears as `myellow0`.
4. Select a vehicle to inspect all navigation values. Selecting a ROS vehicle from the list centers the map on its latest position.

Copy `.env.example` to `.env.local` and set `VITE_ROSBRIDGE_URL` to set the default endpoint when no browser setting exists. Saved settings take precedence over environment defaults. Restart Vite after changing environment files. These browser-visible settings must not contain secrets. Polar always uses ROS; if no bridge or vehicle topics are available, the vehicle list remains empty and connection status is shown.

Navigation messages are validated before being stored. **Waiting** means a matching topic exists but no valid message has arrived. **Live** means valid data was received within five seconds. **Stale** preserves the last position after five seconds without updates. **Unavailable** means the bridge is disconnected or the topic disappeared from discovery. Freshness uses browser reception time, separately from the ROS message timestamp (which may use simulation time). Last-known vehicles remain listed on disappearance/disconnection. No command readiness is inferred.

Subscriptions are limited to ten updates per second with a one-message queue. Polar reconnects after two seconds and recreates subscriptions; changing endpoints cleans up the previous connection. Discovery failures, invalid navigation, and bridge errors are surfaced in the header. The selected-vehicle map menu can call the waypoint service (see below).

Telemetry also discovers each vehicle's `inner_loop/ref/velocity`, `attitude`, `angular_velocity`, `depth`, and `altitude` topics. The mint **Ref** values beside state measurements show the latest raw demand while fresh; missing references or those without an update for five seconds show only a dash. `inner_loop/status` selects ground/water velocity or survey feedback, so keep `farol2_inner_loop` message types available in rosbridge's sourced workspace. Open-loop throttle is shown as a fraction, separately from speed. Altitude reference pairs with the altimeter. These values do not confirm controller activity, and reference updates do not refresh navigation freshness. The Stop button sends one idle request (`std_msgs/msg/Int8`, `{ data: 0 }`) to that vehicle’s `mission_status` topic. It remains available with stale telemetry while ROS is connected and is disabled offline. Feedback confirms sending to rosbridge, not that the vehicle stopped; requests are never automatically retried or replayed. The wave/arrow button opens **Dive**: choose depth or seabed altitude in metres, then hold confirmation for two seconds. Release early to cancel. A successful service reply closes the dialog; errors keep the draft. Reported active dives change the same toolbar button to **Surface**, which directly requests zero depth while leaving horizontal motion running. New dives need fresh navigation and vertical-manager status; unsupported vehicle configurations can reject them. Pause, camera, and expanded charts remain design previews.

If topics appear but never produce valid data, inspect the reported warning, the complete message shape, ROS subscriber QoS compatibility, and bridge topic filters. Heading currently assumes degrees clockwise from north; confirm the publisher's convention during live validation.

ROS browser tests use a controlled rosbridge-protocol WebSocket peer. They exercise discovery, updates, staleness, topic removal, and reconnection; they do not validate a live DDS/rosbridge deployment.

## Logbook

Click **Logbook**, immediately left of Mission, to open a floating field-trial logbook. Drag its title bar to move it, use the bottom-right grip to resize it, or focus the title bar and move it with arrow keys. Escape or × closes the window. It works independently of ROS and does not send vehicle commands.

Click **Detach** in its title bar to move the editor into a separate browser tab. This tab shows only the logbook, without opening another map or ROS connection. Your selected trial, name, unsaved entry/edit, and new-trial form transfer with it. The floating editor closes after the new tab confirms it has opened; if the browser blocks the tab, your draft stays in the original editor. You can also open `/logbook` directly. Saved entries remain shared with other Polar windows.

Create a named logbook for a trial, optionally enter its location, then fill **Your name** and write a comment. **Add entry** (or Ctrl/⌘ + Enter) saves it with a server timestamp. Entries appear newest first, with dates displayed in your local timezone. Search by comment/author, edit or delete individual entries, and use **Export text** for a readable copy. Deletion requires confirmation; original versions and deleted entries remain in the saved JSON for record keeping.

All Polar windows using the **same Polar host URL** share its logbooks. Open windows check for changes every two seconds, with conditional requests to avoid downloading unchanged data. If two people edit the same entry, a revision conflict preserves the unsaved text and asks you to load the latest version before saving. New-entry and edit drafts are private to each browser tab and survive page reloads in that tab. Saves are acknowledged after writing to disk; network/storage errors retain drafts. Retrying an unconfirmed new-entry save uses the same ID to avoid duplicate comments.

The logbook API is included in `npm run dev` and `npm run preview`. Restart an already-running development server after adding this feature. For a built application, run:

```sh
npm run build
npm start
```

This serves the complete app and shared logbook API at `http://127.0.0.1:5180`. The default storage folder is **`polar/data/logbooks/`**, with one readable JSON file per trial. `data/` is excluded from Git. Choose another folder and allow other computers on the field network to connect by setting server environment variables at launch:

```sh
POLAR_LOGBOOK_DIR=/absolute/path/to/field-logbooks POLAR_HOST=0.0.0.0 PORT=5180 npm start
```

Everyone then opens `http://<polar-host>:5180`. During development, use `POLAR_LOGBOOK_DIR=/absolute/path/to/field-logbooks npm run dev -- --host 0.0.0.0` and share port 5173 instead. These are server environment variables, supplied when launching the app. Run **one Polar server per logbook folder**; other windows connect to it rather than starting additional writers. The folder lock prevents two servers from overwriting each other's data. Back up the JSON files; the lock file is runtime bookkeeping.

This first version uses the entered name for attribution and has no user accounts or per-entry permissions. Anyone accessing that Polar host can collaborate. It supports up to 200 trial logbooks, 10,000 entries per book, 6,000 characters per entry, and a 10 MB saved-file limit, with errors surfaced rather than silently truncating notes. The old standalone logbook is preserved as a reference; its existing database is not imported.

## Mission design

Click **Mission**, immediately left of Measure, to open the floating **Design Tools** window. A new workspace starts with a lawnmower. Choose a preset (normal/inverted lawnmower, racetrack, circle, star, figure-eight), use **+ / −** for legs/turns/edges, and drag its box to position it. The eight square handles resize; the round handle rotates. Shift snaps dimensions to 10 m and rotation to 5°. Arrow keys move; Shift-left/right rotates. Middle-button drag pans and the wheel zooms even over a mission.

**Configure** adjusts dimensions, rotation, common or per-segment speeds, and legacy vehicle/formation fields. **Edit points** enables endpoint/arc-handle editing and turns the result into a custom path. Shared endpoints remain connected. For custom paths containing arcs, resize preserves circular geometry by scaling uniformly. **Draw path** builds connected legs by clicking. Hold Shift and move to bend the previous leg into an arc, click to retain it, then release Shift to continue. Right-click or Finish drawing ends the path; the live preview is not committed. Escape closes editing while retaining completed work. You can move the tools window by its title bar or focus the title and use arrow keys.

Missions save automatically in this browser. **Save Polar** downloads an editable JSON collection, retaining preset recipes; **Import** adds Polar JSON or legacy version-3 mission text. **Export mission text** exports the selected generated path for legacy use. Legacy text cannot retain preset recipes, so use Polar JSON when you want to reopen a lawnmower and adjust its leg count. Unknown records, inconsistent arc geometry, and unsupported file formats are reported rather than dropped. DXF/KML/SCXML and version-5 imports are outside this initial port.

Select a **Target vehicle** before **Upload & start**. This publishes a nominal line/arc mission through Farol2's existing `/<vehicle>/addons/Mission_String` interface, which builds the path and starts following immediately. Polar requires fresh navigation and matching UTM frames. Feedback confirms sending to rosbridge, not vehicle execution; this topic has no acknowledgement. Commands are never replayed on reconnect. POINT tasks, explicit segment vehicle IDs, and formation execution are blocked on upload because the inspected backend path builder does not establish those behaviors; they remain supported in files. Live vehicle execution has not been validated by browser tests.

## Measuring

Turn on **Tools → Measure** in the top bar, then hold the left mouse button and drag on the map. The green ruler displays distance in meters and direction in degrees clockwise from north (0° north, 90° east). Hold **Shift** to snap to 45° directions. Release to clear and measure again; click Measure again or press **Escape** to exit. Middle-button dragging pans and the wheel zooms while the tool is enabled.

Distance accounts for the map projection’s scale using spherical ground distance. The angle follows the north-up map direction. This is a temporary two-point ruler, useful for manually measuring cross-track offsets; it does not calculate cross-track error against a mission path automatically.

## Waypoints

Select a vehicle from its marker or the sidebar, then right-click the map and choose **Go here**. **Point** and **Course line** are visible but disabled. Fresh navigation and a connected ROS bridge are required. Escape or clicking outside dismisses the menu.

Polar converts the clicked location to the vehicle’s UTM frame and calls `/<vehicle>/waypoint/send_wp_standard` (`farol2_waypoint/srv/SendWpType1`), with x=northing, y=easting, yaw=0. Feedback reports service acceptance or failure; acceptance is not arrival. A cross in the vehicle’s color marks its latest accepted waypoint, without a text label. A new accepted waypoint moves that vehicle’s cross; failed requests leave its previous cross unchanged. These markers are session-only and clear on reload or changing/restarting the ROS connection. Commands are never retried automatically, including after connection loss or timeout, because an unacknowledged command may already have executed.

The current Farol2 checkout hardcodes forward speed to 0.3 in `wp_standard.cpp`, including after entering the waypoint arrival radius. Polar does not change that backend behavior.

## Vehicle trails

Polar records a colored trail from each vehicle's validated navigation messages, independently of selection, sidebar visibility, and telemetry windows. In the sidebar, **Hide trail** hides only the drawing; recording continues. **Show trail** restores it. **Clear trail** removes that vehicle's retained browser history; recording starts a new track on the next accepted update.

Positions are sampled at up to 2 Hz, skipping exact duplicates (vertical motion is retained). Each point keeps latitude/longitude, depth, WGS 84 and local-datum altitude, frame/datum references, ROS timestamp, and browser reception time. A new segment starts after connection loss, topic disappearance, over five seconds without valid telemetry, frame/datum changes, or a confirmed backwards clock reset. Delayed old packets are ignored. A clock jump backwards by over one second requires two increasing messages in the older epoch before it is accepted as a reset. Zero ROS timestamps use reception-time sampling. Dateline crossings also break the line to avoid drawing across the world.

Trails are stored in browser IndexedDB, separately for each rosbridge endpoint and vehicle. Saved history is restored when the vehicle is discovered again; restoration/reconnection begins a new segment. Writes are batched every two seconds, with additional flush attempts when hiding/leaving the page or changing endpoints. Sudden termination can lose the most recent unsaved points. Storage failures are shown in the header while recording continues in memory. This is an operator display history, not a replacement for ROS-side recording.

The default limit is **3,600 points per vehicle** (about 30 minutes at continuous 2 Hz; duration increases when stationary points are skipped). Change **Trail buffer size** in the sidebar’s **⚙ Settings** to an integer between 100 and 100000. Settings survive reloads in this browser. Lowering the limit immediately trims the oldest points without reconnecting ROS; increasing it permits more future history. `VITE_TRAIL_MAX_POINTS` in `.env.local` supplies the default when no browser setting exists. The sidebar shows only trail visibility and clear controls; the buffer limit is available in Settings. Lowering the limit trims restored history. Oldest points are discarded, not silently treated as a complete mission record.

Polar cannot recover positions from before it first received them; that requires a ROS-side history or recorded dataset.

## Map data

[OpenLayers](https://openlayers.org/) is the open-source map library. Satellite/aerial imagery comes from [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9), a third-party service with its own usage terms, not an openly licensed dataset. Attribution stays visible on the map. This is reference imagery, not a live feed; resolution and acquisition dates vary by location. Imagery detail is requested through level 19. The view zooms through level 24, enlarging level-19 tiles at closer scales so small vehicle/waypoint differences remain visible; this adds no imagery detail or positioning accuracy.

The grid uses WGS 84 latitude/longitude; UTM coordinates use WGS 84 and identify zone and hemisphere (`29N` means zone 29, northern hemisphere). UTM is unavailable outside 80°S–84°N. Displayed decimal precision does not imply survey-grade imagery accuracy.

See [project context](docs/project.md) for requirements and remaining decisions.

## Vehicle data

`src/vehicles/navigation.ts` defines and validates the full Farol2 `NavigationState` structure, keeping ROS names and units. Each vehicle contains `navigation` plus Polar's identity/display fields, reception time, and discovery state. `src/ros/rosbridge.ts` handles WebSocket protocol operations; `src/ros/useRosVehicles.ts` keeps received vehicles in React state. Synthetic navigation fixtures exist only under `tests/fixtures/`; browser UI tests supply them through a controlled rosbridge WebSocket peer, not through an application mode.

The marker reads position and yaw directly from `vehicle.navigation`. The floating telemetry window displays all navigation fields in labeled groups, including vectors, actuator arrays, coordinate references, and timestamps. Scroll its contents to inspect every group; the title bar and close button stay visible. Control-surface angles are shown in degrees with one decimal place. `navigation: null` means no data has arrived, not a position or speed of zero.

Drag the telemetry window's bottom grip to make it taller or shorter. You can also focus the grip and use up/down arrows. Resizing stays within the map and leaves its position and width unchanged.

Each vehicle's telemetry window remembers its own height and map-relative position across closing/reopening and page reloads using browser localStorage. Saved positions are adjusted to remain reachable when the map size changes. Legacy single-window preferences are used as a starting layout when a vehicle has no saved layout. Pin/open state lasts for the current session and is reset by closing a window, refreshing, or changing ROS endpoints. You can focus the title bar and move with arrow keys; interacting with a window brings it forward. The map uses wheel/touch/keyboard controls; the basemap info box, zoom buttons, and reset-view button have been removed.

Vehicle colors can be changed using the **gear beside Hide trail / Clear trail** in each vehicle's sidebar row. **Vehicle settings** contains a color picker; Save applies the same color to its marker, trail, waypoint cross, and sidebar/telemetry indicators. Preferences persist in this browser by vehicle ID. Cancel or Escape discards edits; **Use default color** selects Polar's automatic color again. A storage error is reported if preferences cannot be saved, while the color still applies for the current session.

## Source organization

`src/main.tsx` starts the application; `src/styles.css` holds global styles. Other source files are grouped by feature:

| Folder | Contents |
| --- | --- |
| `src/map/` | Main map screen, workspace sidebar, map layers, coordinate calculations, and right-click menu |
| `src/logbook/` | Shared logbook window, HTTP client, synchronization, and private drafts |
| `src/vehicles/` | Vehicle/navigation data, markers, telemetry windows, sidebar, and waypoint calculations |
| `src/trails/` | Trail recording, drawing, and browser history storage |
| `src/missions/` | Mission geometry, designer, map handles, controls, and file formats |
| `src/measurement/` | Measuring tool and distance/bearing calculations |
| `src/ros/` | Rosbridge connection, ROS vehicle state, and connection status display |
| `src/settings/` | Settings window, validation, and saved preferences |

Interface components and their supporting calculations stay together within each feature. Imports point directly to the files they use. Tests remain under `tests/`, with browser checks in `tests/browser/` and sample data in `tests/fixtures/`.

The supplied SVGs in `branding/` provide the header logo/wordmark and browser icon. Browser settings and per-tab drafts from the previous release are copied into Polar's namespace at startup, without deleting the originals or replacing existing Polar preferences. Previous trail databases are imported once; clearing a migrated trail does not bring back the old history. Previously exported mission documents remain importable, while new exports use the Polar format and filenames. Existing logbook JSON files remain unchanged. Compatibility identifiers are centralized in `shared/legacyNames.ts`; old server environment variables remain accepted as fallbacks, with `POLAR_LOGBOOK_DIR` and `POLAR_HOST` taking precedence.
