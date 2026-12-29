# Mission files

Polar reads and writes two formats:

| Format | Written by | Read by |
| --- | --- | --- |
| **Polar JSON** (`*.json`) | Mission **Save Polar**, CPF **Save JSON**, Survey **Save survey** / **Save workspace** | All three planners |
| **Ponte text, version 3** (`*.txt`) | Mission **Export mission text** | Mission **Import** |

Use Polar JSON when you want to keep editing a design later. The text format stores only the generated geometry, so a preset loses its recipe (for example, its leg count).

## Polar JSON (version 2)

```json
{
  "format": "polar-missions",
  "version": 2,
  "missions": [
    { "type": "individual", "id": "…", "name": "Lawnmower", "origin": [491890, 4290720], "zone": 29, "north": true,
      "preset": "lawnmower", "width": 200, "height": 300, "rotation": 0, "count": 3, "speed": 0.5,
      "segments": [ … ] },
    { "type": "cpf", "reference": { … }, "spacingM": 10,
      "assignments": [ { "vehicleId": "myellow0", "lane": 0 }, { "vehicleId": "mred0", "lane": 1 } ] }
  ]
}
```

- `origin` is UTM `[easting, northing]` in metres. `zone` and `north` give the UTM zone and hemisphere. `rotation` is in degrees and `speed` in m/s.
- `segments` hold the exact geometry as lines and arcs, in metres relative to `origin`. Arcs store a centre and a `direction`: +1 counterclockwise, −1 clockwise. Polar loads geometry exactly as saved and does not regenerate it from the preset.
- In a `cpf` entry, `assignments` maps each ROS namespace to a lane, numbered `0 … N−1` from right to left in the initial direction of travel. Each lane is offset `(lane − (N−1)/2) × spacingM` to the left of the reference path.
- Limits: 2 MB per file, 100 entries, 16 vehicles per CPF entry.

The Mission tool rejects files containing CPF entries, and the CPF tool accepts exactly one CPF entry. Survey accepts any mix and imports each entry as a separate survey. Files from earlier Polar releases (version 1) can still be read.

## Ponte text (version 3)

This is the format of the legacy Ponte GCS, and the format Farol2's `Mission_String` topic expects.

```text
# Version
3
# Reference easting, northing, UTM zone + latitude band
480000 4280000 29S
LINE 0 0 100 0 0.5 -1
ARC 100 0 100 25 100 50 0.5 1 25 -1
LINE 100 50 0 50 0.5 -1
```

- Coordinates are east/north offsets in metres from the reference point.
- The letter after the zone is a **latitude band**, not a hemisphere: `29S` is Portugal, in the northern hemisphere.
- Records: `LINE`, `ARC`, `POINT` and `FORMATION`. `POINT` tasks and formations can be imported and exported, but not uploaded to a vehicle.
- Version 5, DXF, KML and SCXML are not supported.

## Sample missions

[`sample_missions/`](../sample_missions) has missions that are repeated in trials, as Polar JSON. Open one with Mission **Import**. They were converted from the Ponte files with the same names, and keep the same coordinates and speeds.

| File | Path | Speed |
| --- | --- | --- |
| `line_mission_tejo_east.json` | 848 m line on the Tejo, course 076° | 0.4 |
| `line_mission_tejo_west.json` | The same line, course 256° | 0.3 |
| `line_mission_tejo_south.json` | 563 m line on the Tejo, course 167° | 0.3 |
| `line_mission_tejo_north.json` | The same line, course 347° | 0.3 |

They were made for the magicelectric. Its inner loop runs surge in open loop by default, so there the speed is a share of the maximum RPM (0.3 is 660 RPM), not m/s. On other vehicles, check the speed first.

> [!WARNING]
> **Upload & start** starts the mission at once, and the vehicle heads for the path from wherever it is. Drive it to open water near the start of the line first.
