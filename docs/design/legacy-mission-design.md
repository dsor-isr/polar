# Ponte mission designer investigation

Scope: understand the active legacy implementation before porting it. No Polar mission editor or ROS mission execution was implemented as part of this investigation. Legacy Ponte was left unchanged.

## How the feature fits together

Ponte has two representations of a mission:

1. An editor recipe: preset type, center, width, height, rotation, a type-dependent count, vehicle assignment, and common speed.
2. Generated geometry: an ordered list of line/arc/point segments relative to a UTM reference point, with speed and vehicle information.

The selected recipe regenerates geometry as its box changes. Imported or manually modified geometry is treated as a custom/preloaded mission. Multiple missions can coexist in `missions_to_be_displayed`; the selected box (`mySel`) determines which mission the floating Design Tools window edits. Mission selection and the currently selected vehicle are separate concepts; upload uses the currently selected vehicle.

The active designer is `scripts/mission_box_planning.js`, loaded by `index.html`. Older helpers and the separate `to_add/designtab` prototype must not be mistaken for the active UI.

## Entry points and map interaction

The mission toolbar submenu has **Edit existing missions**, **Design new mission**, and **Design section by section**. New creates a normal lawnmower at the map center, initially a square with size one-quarter of the smaller visible map dimension. `Box2` starts with count 3, speed 0.3 m/s, and vehicle ID -1. Edit reconstructs boxes around existing missions, using recipe metadata when it is still available in memory.

Selecting a mission shows a rectangular editing box, eight resize handles, and one rotation handle. Dragging the box moves the mission; dragging handles changes dimensions or rotation. Its annotations show width, height, rotation, lawnmower spacing where applicable, and calculated mission statistics. Multiple missions can be selected in turn.

Arrow keys move the selected mission by 0.5% of the visible map width/height. Shift+left/right rotates by 0.1°. Shift during mouse resizing rounds rotation to 5° and dimensions to 10 m, despite comments claiming different increments. Escape closes design mode; Delete clears the selected mission. Closing the editor leaves its mission in the displayed mission collection rather than discarding the design.

## Design Tools window

The title bar is draggable. The active buttons, left to right, are:

| Button | Actual action |
| --- | --- |
| Upload | Serialize and send the selected mission to the currently selected vehicle |
| Configurations | Open speed and vehicle/formation configuration |
| + | Increase the preset count |
| − | Decrease the preset count |
| Next type | Cycle through preset types, preserving box dimensions/placement |
| Move single point | Toggle point-level editing and show point IDs |
| Clear | Remove the selected mission; exit design mode if none remain |

The count means legs for lawnmowers, turns for Zero/circle/eight, and edges for stars. Star count changes by two; entering Star forces an odd count of at least five, while decrement can reach three. Lawn generation clamps the effective count to at least two. The inverted-lawn decrement handler does not apply the same explicit clamp as the normal lawn handler.

The configuration page supports one speed for all segments or individually specified segment speeds. It also supports all vehicles or selected vehicle IDs with formation offsets along and across the nominal path. Per-segment speed edits turn off the standard-preset flag. The old UI passes configuration through localStorage and window messages.

## Presets and generated geometry

| Internal type | UI name / interpretation | Geometry |
| --- | --- | --- |
| 1 | Pre-loaded mission | Transform a saved copy of the existing geometry |
| 2 | Lawnmower normal | Parallel straight legs joined by alternating semicircles |
| 3 | Lawnmower inverted | Same generator, opposite initial traversal direction |
| 4 | Zero — racetrack/oval | Repeated straight–semicircle–straight–semicircle laps, followed by an additional straight |
| 5 | Circle | Two semicircular arcs per turn |
| 6 | Star | Closed crossing polygon with an odd number of edges |
| 7 | Eight | Crossing straight segments and opposite-turning circular arcs |
| 8 | Section-by-section mode | Interactive custom construction; outside the normal preset cycle |

For a lawnmower box of width W, height H, and N legs: spacing = W/(N−1), turn radius = spacing/2, and the generator's interior leg length = H−spacing. Adding legs keeps the box size and reduces spacing/turn radius; it does not extend coverage width. Entry and exit straights include extra half-spacing, so they are not identical to interior legs. N legs produce N lines and N−1 arcs.

Zero uses box width as the semicircle diameter and H−W as straight length. Circle radius is half the smaller box dimension. Star uses half the smaller dimension as its vertex radius. Eight adjusts proportions internally if the height is too small relative to width. These dependencies matter when matching drag/resize behavior; presets are not arbitrary collections of clicked waypoints.

## Point editing and section-by-section mode

Move-single-point lets the user drag segment endpoints and arc control points. Shared endpoints propagate to neighboring segments of the same vehicle; arc parameters are recalculated. Overlapping candidate points prompt for a point ID. The result becomes custom/preloaded geometry, with an updated original copy, rather than continuing to regenerate from the old preset.

Section-by-section mode builds connected straight legs from successive clicks with a live preview. Shift reshapes the preceding leg into an arc through the cursor. Right-click or Escape ends the design and removes the uncommitted preview segment. Delete removes the mission. This is a distinct editing workflow from changing preset type.

## Mission text files

The main interchange format is plain text, version 3. Blank lines and lines starting with `#` are ignored. The first useful line is the version; the second is a UTM reference easting, northing, and zone label. Segment coordinates are local meter offsets from that reference, with x=east and y=north. This differs from the direct Farol2 waypoint service's x=northing, y=easting.

For example, this defines a 100 m eastbound leg, a counterclockwise half-turn of radius 25 m, then a westbound leg 50 m north of the first:

```text
# Version
3
# Reference easting, northing, UTM zone/band
480000 4280000 29S
LINE 0 0 100 0 0.5 -1
ARC 100 0 100 25 100 50 0.5 1 25 -1
LINE 100 50 0 50 0.5 -1
```

The `S` in Portuguese examples such as `29S` is a latitude-band label; it must not be treated as the southern-hemisphere flag used elsewhere in Polar.

Supported/advertised records:

```text
FORMATION vehicleId alongOffset acrossOffset [more triples...]
LINE startX startY endX endY speed [vehicleId] [gamma] [user data]
ARC startX startY centerX centerY endX endY speed direction radius [vehicleId] [gamma] [user data]
POINT x y arrivalRadius speed heading holdTime [vehicleId] [gamma] [user data]
DEPTH depth time [vehicleId] [gamma] [user data]
ALT altitude time [vehicleId] [gamma] [user data]
```

Arc direction is -1 clockwise and +1 counterclockwise in the file's east/north frame. Vehicle -1 represents nominal/shared geometry; positive legacy vehicle IDs refer to the configured vehicle list. Formation offsets derive vehicle paths from nominal geometry. A POINT's documented hold time is 0 to continue, -1 indefinitely, or a positive number of seconds.

The frontend parser actually constructs LINE, ARC, POINT, and FORMATION records. DEPTH/ALT appear in the serializer's format comments and are parsed by Farol2's console parser, but are not constructed by Ponte's `parseTxt`. POINT's internal dictionary is also inconsistent with the documented fields: its vehicle index is 2, which overlaps the documented arrival radius. Do not assume the comments form a lossless frontend contract. Optional gamma/user-data support is inconsistent across record types and serializers.

Version 5 is another frontend-supported text variant with a latitude/longitude origin followed by a local translation. The inspected Farol2 console parser only accepts version 3. Ponte also has KML, DXF, and MORPH SCXML import paths and SCXML export; these are separate adapters, not preset-specific file formats.

## Recipe persistence and sending

While designing, Ponte stores a recipe string on each generated mission:

```text
#STDMISSION,type,centerEasting,centerNorthing,width,height,count,rotationRadians,vehicleId,speed
```

`standard_mission_flag` and this string allow re-entering the editor as a preset during the browser session. However, `toText()` does not emit this recipe, and `parseTxt()` ignores comment lines. Normal save/load therefore preserves generated geometry but loses preset identity and parameters. The normal text file is a compiled path, not a complete editable preset document.

Upload calls the same text serializer, removes comments/blank lines, joins records with doubled tabs, and sends a string via the legacy HTTP console bridge to the selected vehicle's `addons/Mission_String` interface. Polar should distinguish an editable mission document from an exported execution path, and separately investigate execution acknowledgement before implementing upload. This inspection did not send commands or establish live Farol2 mission behavior.

## Confirmed quirks to avoid copying silently

- Text save/load loses the preset recipe.
- `toText()` calls `tareMission(mission.mission)` on the global mission, rather than safely serializing only its receiver; export can mutate unrelated geometry/reference state.
- Zero and Circle generators leave their returned UTM-zone field empty in the exercised cases.
- Eight does not accept the selected common speed/vehicle arguments from the box generator; the exercised output uses the global 0.5 m/s default and nominal vehicle ID.
- Repeated Eight output has a continuity break between turns because its trailing extra line is followed by the same line's start in the next turn.
- Some schema fields advertised in comments are missing or inconsistent in the frontend implementation.
- The example racetrack file inspected has stored arc radii that disagree with its endpoint/center geometry. Import validation must check geometry, not merely parse numbers.
- `send_mission_toVehicle` accepts a vehicle argument but still uses the global selected vehicle for its destination.

These are code-level findings, not a claim that all have been reproduced through the old browser UI.

## Verification and source map

Read the active script-loading and event paths. Ran original `Mission_Files.js`, `Mission_Planning.js`, and `Mission_Definition.js` in an isolated Node VM with a fixed scenario and no browser/ROS transport. Verified generated segment counts and continuity, and parsed/serialized/reloaded an existing version-3 racetrack file. Observed counts: four-leg lawnmower 7 segments; two-turn Zero 9; two-turn circle 4; five-edge star 5; two-turn Eight 10, with the continuity issue noted above. Existing racetrack text round-tripped as five segments with `standard_mission_flag=false`.

Key sources, relative to the legacy root:

- `index.html:88` — Design Tools markup and actions; `:244` — mission toolbar submenu.
- `scripts/navigation_bar.js:167` — edit/new/custom entry points and mode switching.
- `scripts/mission_box_planning.js:83` — editor box; `:418` — initialization; `:635` — regeneration; `:750` — keyboard; `:845` — drag/point editing; `:1498` — toolbar actions.
- `scripts/Mission_Planning.js:37` — lawnmower; `:128` — Zero; `:944` — Eight; `:1238` — circle; `:1269` — star; `:1410` — upload.
- `scripts/Mission_Definition.js:56` — origin normalization; `:250` — shared endpoint edits; `:390` — Line; `:484` — Arc; `:635` — POINT.
- `scripts/Mission_Files.js:57` — text parser; `:142` — text export; `:229` — file import dispatch.
- `pages/mission_design_configs.html` — speed and formation configuration.
- `Mission_Files/Vehicle_Missions/missao_mission_specification.txt` — documented format and examples.
- `Mission_Files/201603_WiMUST/20160401_racetrac_one_loop.txt` — real exported example.
- `../farol2/farol2_console/src/console_parser.cpp:269` — separate backend parser, accepting version 3.
