# Garmin AXIS for MSFS 2020/2024 & iPad

Clean-room, open-source simulation of the **Garmin AXIS™ Flight Display System** (`GDU 116NC` / `116C` / `116B`) built with a single shared TypeScript avionics engine (`@axis/core`) and pure HTML5 Canvas 2D + SVG UI (`@axis/ui`, **zero WebGL**, **ES2019**), powering both **MSFS 2020/2024 In-Game Panels** and **iPad full-screen Safari PWA** displays.

![Garmin AXIS Split-Screen PFD & Moving Map](docs/screenshots/pfd-clean.png)

## Features

- **Primary Flight Window (PFW)**
  - **Synthetic Vision Technology (SVT)**: Pure Canvas 2D VoxelSpace 2.5D terrain rendering driven by worldwide Terrarium/SRTM DEM tiles, airport flags, and survey-grade **FAA ADDS 4-corner runway polygons** with centerline dashes and threshold piano-key bars.
  - **Flight Instrumentation**: Condensed medium-weight aviation typography, rolling-drum Airspeed & Altimeter tapes, ±3000 FPM chamfered VSI, roll arc with ±45° green roll-limit ticks & slip/skid indicator, pitch ladder, Flight Director command bars, `TAS/GS`, `METAR °M` / Wind box, Flaps/Elevator/Aileron Trim indicator, Baro Minimums bug, and `DALT`.
  - **HSI & Navigation**: Full 360° / Arc HSI with `2.5NM` moving-map inset, Bearing Pointers 1 & 2, cyan Heading Bug, magenta/green CDI + lateral deviation bar, active leg & RNP status, and `HDG`/`DTK` corner pills.
- **Engine Indication System (EIS)**
  - Compact left EIS strip with circular analog `MAN IN` / `RPM` gauges, `FUEL GPH` / `OIL PSI` / `OIL °F` sliders, dual vertical fuel tank columns, inline `CHT`/`EGT` cylinder bar graph, and electrical stack.
  - Full MFW **Engine App** with Lean Assist peak-find, Fuel Computer totalizer, and CAS System Alert Window (SAW).
- **Multi-Function Window (MFW) & Avionics**
  - **Interactive Moving Map**: Shaded topographic map with FAA airspaces (Class B/C/D/E), IFR fixes, navaids, roads/place names, radial touch menu, live **NEXRAD radar (`WX`)**, live **OpenSky ADS-B Traffic + TargetTrend (`TFC`)**, and **Vertical Situation Display (`VSD`)** DEM profile.
  - **FMS / Flight Plan & Procedures**: IFR/VFR Flight Plan Engine, Direct-To (`D→`), Waypoint Info (`WPT`), Nearest Airports with 1-tap CTAF/TWR tuning, Departures/Arrivals/Approaches, FAA AIM holding patterns, and VNAV/VDI.
  - **GFC 500 AFCS & Smart Glide™**: GFC 500 mode engine, GMC 507 touch controller, 50 Hz GSA 28 servo loop, Smart Glide™ best-glide airport selection, and 4-place Audio Panel.
  - **Top CNS & Configurable Data Bar**: Circular-keypad COM/NAV/XPDR tuning modals, live clickable timer, and dual-screen `GDU1`/`GDU2` synchronization.

See [docs/feature-matrix.md](docs/feature-matrix.md) for the full feature breakdown.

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
Open `http://127.0.0.1:18116` in your browser, or open the URL printed by the bridge on your iPad in Safari (`Share → Add to Home Screen`) for full-screen PWA mode.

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
| `@axis/msfs-package` | Ready-to-drop MSFS 2020/2024 Community In-Game Panels (`GDU1` & `GDU2`) |

## Clean-Room Notice

This project is an independent, clean-room simulation developed strictly from public documentation and open aviation data sources (OurAirports, FAA ADDS, AWS Terrarium DEM, NOAA AWC, IEM Mesonet, OpenSky Network). No proprietary assets or binaries are included. Garmin® and AXIS™ are trademarks of Garmin Ltd.

## License

MIT
