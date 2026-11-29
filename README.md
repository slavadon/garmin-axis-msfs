# Garmin AXIS for MSFS 2020/2024 & iPad

Clean-room, open-source simulation of the **Garmin AXIS™ Flight Display System** (`GDU 116NC` / `116C` / `116B`) built with a single shared TypeScript avionics engine (`@axis/core`) and HTML5 Canvas 2D + SVG UI (`@axis/ui`, zero WebGL, ES2019) powering both **MSFS 2020/2024 In-Game Panels** and **iPad full-screen PWA displays**.

## Quick Start

```bash
pnpm install
pnpm build
pnpm test
```

### Run in Mock Mode (no MSFS required)
```bash
pnpm dev:mock
```
Then open `http://127.0.0.1:18116` on your PC or scan the printed QR code from your iPad in Safari (`Share -> Add to Home Screen`).

### Run with Live MSFS 2020 / MSFS 2024
1. Copy `packages/msfs-package/out/garmin-axis-msfs` into your MSFS Community folder.
2. Start the companion bridge:
   ```bash
   pnpm dev:sim
   ```
3. Launch a flight in the **Asobo C172 G1000** or **Carenado CT182T G1000** and open **Garmin AXIS GDU1** from the in-game toolbar (and/or open the iPad PWA).

## Packages

- `@axis/protocol` — Shared telemetry, config, state, and command wire contract
- `@axis/core` — Platform-agnostic Garmin AXIS avionics engine & airframe profiles (`c172_g1000`, `c182t_g1000`)
- `@axis/ui` — Shared Canvas 2D + SVG + Preact display (ES2019, zero WebGL, Coherent GT-safe singleton WebSocket)
- `@axis/ipad-pwa` — Full-screen iPadOS PWA host (Wake Lock, touch lock, GDU1/GDU2 selector)
- `@axis/bridge` — Local companion hub (`node-simconnect` 50Hz + `SyntheticSimAdapter` + WebSocket/HTTP server)
- `@axis/msfs-package` — Ready-to-drop MSFS 2020/2024 Community In-Game Panels (`GDU1` & `GDU2`)

## License

MIT
