# Garmin AXIS for MSFS 2020/2024 & iPad

Clean-room, open-source simulation of the **Garmin AXIS™ Flight Display System** (`GDU 116NC` / `116C` / `116B`) built with a single shared TypeScript avionics engine (`@axis/core`) and pure HTML5 Canvas 2D + SVG UI (`@axis/ui`, **zero WebGL**, **ES2019**), powering both **MSFS 2020/2024 In-Game Panels** and **iPad full-screen Safari PWA** displays with bidirectional **Working Title G1000 NXi** synchronization.

![Garmin AXIS Split-Screen PFD, Moving Map & VSD](docs/screenshots/pfd-clean.png)

## Screenshots

| Full-Screen SVT PFD | Active Flight Plan & VNAV |
| :---: | :---: |
| ![Full-Screen SVT PFD](docs/screenshots/full-pfd-svt.png) | ![Active Flight Plan](docs/screenshots/fpl-active.png) |
| **Split Engine Fuel Computer & Range Map** | **GFC 500 / GMC 507 AFCS & ESP™ / USP** |
| ![Split Engine Fuel Computer](docs/screenshots/eis-fuel-map.png) | ![GFC 500 AFCS Panel](docs/screenshots/afcs-gfc500.png) |
| **Waypoint Info, Runways, METAR & Charts** | **LRU Information & Live Diagnostics** |
| ![Waypoint Info](docs/screenshots/waypoint-info.png) | ![LRU Information](docs/screenshots/settings-lru.png) |
| **Unusual Attitude Recovery & TAWS** | **Split PFD + Moving Map + VSD Airspaces** |
| ![Unusual Attitude Recovery](docs/screenshots/unusual-attitude.png) | ![Split PFD Map VSD](docs/screenshots/pfd-clean.png) |

## Features

- **Primary Flight Window (PFW)**
  - **Synthetic Vision Technology (SVT)**: Pure Canvas 2D VoxelSpace 2.5D terrain rendering driven by worldwide Terrarium/SRTM DEM tiles, smooth water/shoreline masking, crisp 1px world grid, airport flags, survey-grade **FAA ADDS 4-corner runway polygons** with threshold numbers & extended centerlines, Check Runway / SurfaceWatch pill, and 3D magenta **Pathways (HITS)** boxes.
  - **Flight Instrumentation**: Condensed aviation typography, rolling-drum Airspeed & Altimeter tapes with aircraft-specific V-speed arcs & striped ground tape, ±3000 FPM chamfered VSI, roll arc with ±45° green roll-limit ticks & slip/skid indicator, pitch ladder, dual/single-cue Flight Director, curved **AOA Indicator**, **G-Meter** (`-1.5G..+4.0G`), **Unusual Attitude Recovery** aids (red chevrons, off-screen dashed horizon, classic sliding inclinometer ball & TAWS `TERRAIN` banner), `TAS/GS`, Wind box, Flaps/Trim indicator, Altimeter Meters overlay, Baro `IN`/`HPA` + `STD` preset + FL180 Transition Alert, Baro Minimums bug, `DALT`/`AGL`, and tactile mouse-wheel & direct-touch bug keypads (`Set To Current` / `Set To Minimums`).
  - **HSI & Navigation**: Full 360° / Arc HSI with heading-up `2.5NM` moving-map inset (route, runways & traffic), True Heading (`°T`) reference, Bearing Pointers 1 & 2 + info boxes, cyan Heading Bug, magenta/green CDI + lateral deviation bar, active leg & RNP status, and `HDG`/`DTK` corner pills.
- **Engine Indication System (EIS)**
  - Compact left EIS strip with circular analog `MAN IN` / `RPM` gauges, `FUEL GPH` / `OIL PSI` / `OIL °F` sliders, dual vertical fuel tank columns, inline `CHT`/`EGT` cylinder bar graph (4-cyl `c172_g1000` & 6-cyl `c182t_g1000` profiles), and electrical stack.
  - Full MFW **Engine App** with `Monitor | Lean | Normalize` Lean Assist peak-find, `EIS Menu` Fuel Flow Calibration, split **Fuel** tab pairing Fuel Computer totalizer (`Fuel Used`, `Fuel Remaining | Add`, `Endurance`, `No-Wind Range`, `Economy`, `Fuel at Dest`) with a live **Fuel Range Map**, Fuel Reserve/Imbalance alerts, and CAS System Alert Window (SAW).
- **Multi-Function Window (MFW), FMS & Avionics**
  - **Interactive Moving Map & VSD**: Garmin aviation slate-blue water & olive topo palette, Relative Terrain TAWS basemap, FAA Class B/C/D/E airspaces, IFR fixes, navaids, User Waypoints (`P.POS` & `BRG/DIS`), Fuel Range Rings (`45-min` reserve + max), radial touch menu (ETE & 1-tap `COM1`/`COM2`), live **FIS-B Weather** (`NEXRAD`, `METAR`, `AIRMET`, `SIGMET`, `CWA`, `NOTAM/TFR`, `Winds Aloft`, `PIREPs`), live **OpenSky ADS-B Traffic + TargetTrend**, and **Vertical Situation Display (`VSD`)** with DEM terrain, Class B/C/D/SUA vertical airspace shelves, and Smart Glide™ descent profile.
  - **FMS / Flight Plan & Procedures**: Bidirectional **WT G1000 NXi** (`wtg1000-nxi-enhancements`) sync, Stored Flight Plan Catalog (`Load` / `Invert & Load`), `Inset Type` (`None | Map | VSD`), VNAV Defaults, Direct-To (`D→`) with Recents & `Course / Radial`, Waypoint Info (`Info`, `Frequency`, `Runway` live SVG wind-vector diagram, `Weather` decoded METAR/TAF, `NOTAMs`, `Directory`, `Charts`), Nearest Airports & Airspaces, Departures/Arrivals/Approaches, FAA AIM Holding Patterns (`Hold at Present Position`), and Parallel Track.
  - **GFC 500 AFCS & Smart Glide™**: GFC 500 mode engine, GMC 507 touch controller with **Envelope Protection (`ESP™ / USP`)** roll/pitch meters & `SYNC ALT`, 50 Hz GSA 28 servo loop & MSFS AP Sync, Emergency Menu (`Smart Glide Enabled`, circling direction), and 4-place right-pane Audio Panel.
  - **Top CNS Bar, Settings & Tools Suite**: Circular-keypad COM/NAV/XPDR tuning modals (`25/8.33 kHz`, `121.500` Guard, Morse ID, 3-tab `Find COM`: `Nearest | Flight Plan | Presets`), configurable Top Data Bar, Quick/User Timers, `Quick Actions → Radios` hub, `Brightness (Manual | Auto)`, `Screen Clean (15s Touch-Lock)`, and dedicated **System Settings** (`Database Status`, `LRU Information`, `Sensors FMS Position`, `Display`, `Units & Time`, `Alerts`, `Connection Settings`, `Demo Controls`) with dual-screen `GDU1`/`GDU2` sync.

See [docs/feature-matrix.md](docs/feature-matrix.md) for the complete Wave 1–41 feature coverage matrix.

## Verification & Quality

- **31/31** automated unit & integration tests (`@axis/core`, `@axis/ui`, `@axis/bridge`, plus `verify-package` Coherent GT ES2019/zero-WebGL/zero-VFS-overlap checks).
- **74/74** multi-viewport Chrome CDP runtime DOM, console-error, overflow, and clipping QA checks (`1280×782` & `1024×768`).
- **18/18** live interactive Chrome CDP end-to-end click-through tests covering touch modals, menus, flight plan workflows, and settings drawers.
- Visually audited against **145** Garmin AXIS (`GDU 116NC`) PC Trainer submenu tree captures.

## Quick Start

### Prerequisites
- Node.js `>= 20`
- `pnpm` `>= 10`

### Install, Build & Test
```bash
pnpm install
pnpm build
pnpm test
```

### Run in Mock Mode (no MSFS required)
```bash
pnpm dev:mock
```
Open `http://127.0.0.1:18116` in your browser, or open the LAN URL printed by the bridge on your iPad in Safari (`Share → Add to Home Screen`) for full-screen PWA mode.

### Run with Live MSFS 2020 / MSFS 2024
1. Copy `packages/msfs-package/out/garmin-axis-msfs` into your MSFS `Community` folder.
2. Start the local SimConnect companion bridge:
   ```bash
   pnpm dev:sim
   ```
3. Launch a flight (e.g., **Asobo C172 G1000** or **Carenado CT182T G1000**) and open **Garmin AXIS GDU1** from the MSFS in-game toolbar and/or connect your iPad PWA.

## Monorepo Packages

| Package | Description |
| --- | --- |
| `@axis/protocol` | Shared telemetry, configuration, state, and command wire contract |
| `@axis/core` | Platform-agnostic Garmin AXIS avionics engine, FMS, EIS, GFC 500 AFCS, Smart Glide™, and airframe profiles (`c172_g1000`, `c182t_g1000`) |
| `@axis/ui` | Shared Canvas 2D + SVG + Preact display (ES2019, zero WebGL, Coherent GT-safe singleton WebSocket) |
| `@axis/ipad-pwa` | Full-screen iPadOS PWA host (Wake Lock, touch lock, GDU1/GDU2 selector) |
| `@axis/bridge` | Local companion hub (`node-simconnect` 50 Hz, `SyntheticSimAdapter`, worldwide DEM/OurAirports/FAA ADDS/NOAA/OpenSky services, HTTP/WS server) |
| `@axis/msfs-package` | Ready-to-drop MSFS 2020/2024 Community In-Game Panels (`GDU1` & `GDU2`) + WT G1000 NXi sync plugin |

## Clean-Room Notice

This project is an independent, clean-room simulation developed strictly from public documentation and open aviation data sources (OurAirports, FAA ADDS, AWS Terrarium DEM, NOAA AWC, IEM Mesonet, OpenSky Network). No proprietary assets or binaries are included. Garmin® and AXIS™ are trademarks of Garmin Ltd.

## License

MIT
