# Garmin AXIS Hardware Display — Session Handoff

> **Purpose:** Complete technical handoff for a dedicated hardware engineering session whose goal is to design, spec, and build physical **Garmin AXIS (`GDU 116NC` / `116C`)** display + bezel hardware to host the open-source **`garmin-axis-msfs`** avionics software.

---

## 1. Project & Repository Context

- **Repository:** `C:\Users\slava\.gemini\antigravity\scratch\garmin-axis-msfs`
- **GitHub:** `https://github.com/slavadon/garmin-axis-msfs` (latest `main`: commit `9e76362`)
- **What Exists Today (Production-Ready Software Stack):**
  - **`@axis/bridge` (`packages/bridge`):** Node.js/TypeScript server (`port 18116`, HTTP + WebSocket `/ws`) connecting to MSFS 2020/2024 via SimConnect + Working Title G1000 NXi sync, serving worldwide navdata (71,366 airports), dual-res DEM terrain, live NOAA weather, ADS-B traffic, and **Navigraph Charts API v2 / FAA d-TPP current-AIRAC charts**.
  - **`@axis/core` (`packages/core`):** Avionics state machine (FMS/LPV/VNAV/holds, GFC 500X AFCS, EIS lean assist/fuel computer, Smart Glide, bezel key & dual-concentric knob logic).
  - **`@axis/ui` (`packages/ui`) + `@axis/ipad-pwa` (`packages/ipad-pwa`):** Pure **HTML5 Canvas 2D + Preact** flight display UI (**zero WebGL**), 60fps PFD/SVT/HSI + MFW (Moving Map, VSD, FPL/Procedures, Charts, Weather, Traffic, EIS, Emergency), plus Web Audio + SpeechSynthesis cockpit aural alerts (`Minimums`, `500ft`, `Altitude Alerter`, `Autopilot Disconnect`, `TAWS-B`, `Traffic`).
  - **`@axis/protocol` (`packages/protocol`):** Shared TypeScript WebSocket protocol types for commands, telemetry, and multi-display topologies (`single_116nc`, `dual_pfd_mfd`, `dual_pfd`).

---

## 2. Target Hardware Form Factor (Garmin AXIS `GDU 116NC`)

### 2.1 Display Panel Requirements
| Parameter | Specification | Notes |
| --- | --- | --- |
| **Target Diagonal** | **11.6"** landscape (real GDU 116 size; 10.1"–12.1" acceptable if sourcing constraints dictate) | Software UI is tuned 1:1 for `16:10` landscape (`1280×800` CSS logical px). |
| **Aspect Ratio** | **16:10** (strongly preferred) or 16:9 | At `1280×800` logical px (`782px` active viewport height without virtual bezel), all PFD/MFW/CNS elements match 1:1. Compact CSS breakpoint activates `< 1140px`. |
| **Physical Resolution** | `1280×800` (1×) or `1920×1200` / `2560×1600` (HiDPI `dpr=2`) | Canvas 2D renderer explicitly supports up to `dpr = 2`. |
| **Touchscreen** | **10-point Projected Capacitive (PCAP)**, optically bonded matte/anti-glare glass | Required for map pan/pinch, radial menu, touch keypads (`AxisTouchKeyboard`), and chart pan/zoom. Zero native HTML inputs exist in the UI — 100% finger-friendly touch targets (`>= 42px`). |
| **Brightness** | `>= 500 nits` (indoor sim) / `800–1000 nits` (sunlit cockpit) | Software dimmer exists, plus optional hardware PWM backlight control driven by ambient light sensors. |
| **Refresh Rate** | `60 Hz` | Bridge streams SimConnect telemetry at `50 Hz`; PFD renders at `60 fps`. |
| **Audio Output** | Integrated stereo speaker / 3.5mm headset-mix line-out (or routed on host PC) | Used by `@axis/ui` Web Audio + SpeechSynthesis cockpit aural alerts (`axisAudioEngine.ts`). |

### 2.2 Bottom Physical Bezel Controls (Exact 1:1 Match to `VirtualBezel.tsx`)
Looking at the bottom chin bezel of the Garmin AXIS GDU 116 from **left to right**:

```text
[ LEFT DCK ]  [ BACK ]  (ALS)  [ MENU ]  [ EMER ]  |  [ USB-C ]  |  [ D-> ]  [ MENU ]  (ALS)  [ BACK ]  [ RIGHT DCK ]
```

#### Physical Input Inventory (Per GDU Unit)
1. **2× Dual-Concentric Rotary Encoders with Momentary Push Switch (`LEFT DCK`, `RIGHT DCK`)**
   - Recommended parts to evaluate: **Elma E37** (aviation-grade feel, `16`/`32` detents), **Bourns PEC11D / PropWashSim dual concentric**, or **Alps EC11E** dual-concentric.
   - **6 electrical channels per encoder** (Outer A/B, Inner A/B, Center Push SW + GND) = **10 digital inputs** for both knobs.
   - **Current Software Mapping (PFD / Split mode — `packages/core/src/engine/axisEngine.ts`):**
     - `LEFT OUTER`: Selected Altitude (`±100 ft` per detent; consider velocity acceleration on fast turns).
     - `LEFT INNER`: Selected Heading (`±1°` per detent).
     - `LEFT PUSH`: Sync Heading Bug to current magnetic heading.
     - `RIGHT OUTER`: Baro Altimeter (`±0.01 inHg` per detent).
     - `RIGHT INNER`: Selected Course / OBS (`±1°` per detent).
     - `RIGHT PUSH`: Toggle `STD` Baro (`29.92 inHg`).
     - *(In `MFD1` role, Left DCK = Map Range / Page / Pan; Right DCK = FMS Outer / Inner Cursor / ENT — ready to expand in `axisEngine.ts`.)*
2. **6× Backlit Tactile Pushbuttons (Aviation Silicone Elastomer or Low-Profile Tactile + Laser-Etched Acrylic/ABS Keycaps)**
   - Left cluster: `BACK` (left), `MENU` (left — PFW Menu), `EMER` (Emergency / Smart Glide).
   - Right cluster: `D→` (Direct-To), `MENU` (right — MFW Menu), `BACK` (right).
   - **Firmware Gesture Support:**
     - **Short press:** immediate command on release (or press for `EMER`).
     - **Long press (`>= 600ms`) on `BACK`:** sends `longPress: true` → toggles **Split / Full Screen**.
     - **Double press (`< 450ms`) on `MENU`:** handled by engine → toggles **Apps Drawer**.
   - **Keycap Legends:** White/warm-white LED backlighting (PWM dimmable via MCU to track display brightness or cockpit dimmer bus!).
3. **2× Ambient Light Photodiodes (`ALS`, optional)**
   - Positioned symmetrically between `BACK` & `MENU` on both sides (matching real GDU 116 hardware). Can feed MCU ADC for automatic hardware backlight PWM dimming.
4. **1× Center Recessed USB-C Port**
   - Matches real GDU 116 center bezel slot — can serve as panel service/programming port, flight-plan/chart transfer port, or clean pass-through.

### 2.3 Optional Companion Hardware Module (Phase 2)
- **GFC 500X / GMC 507 Dedicated Autopilot Panel** (mounted above or alongside GDU):
  - All commands already exist in `packages/protocol/src/commands.ts`: `AFCS_TOGGLE_AP`, `AFCS_TOGGLE_FD`, `AFCS_TOGGLE_YD`, `AFCS_SELECT_LATERAL` (`HDG`, `TRK`, `NAV`/`GPS`), `AFCS_SELECT_VERTICAL` (`ALT`, `VS`, `IAS`), `AFCS_TOGGLE_VNAV`, `AFCS_TOGGLE_APR`, `AFCS_PRESS_LVL`, `AFCS_PRESS_TOGA`, `AFCS_WHEEL_STEP` (nose-up/down thumbwheel), plus `BUG_SET_HDG` / `BUG_SET_ALT`.

---

## 3. Compute & System Architecture Options (Trade-Offs for Hardware Session)

The software stack is **100% web-based (`@axis/ipad-pwa` served by `@axis/bridge`) with zero WebGL**, which unlocks three distinct physical architectures:

| Option | Architecture | Pros | Cons / Risks |
| --- | --- | --- | --- |
| **A. Embedded All-in-One GDU (Recommended for Standalone Cockpit Unit)** | **Raspberry Pi 5 / CM5** (or Radxa/x86 N100 SBC) + **11.6" IPS PCAP Touchscreen** + **RP2040 / ESP32-S3 Bezel PCB** inside CNC/3D-printed chassis. Single power + Ethernet/Wi-Fi cable to MSFS PC. | True standalone avionics LRU; zero extra HDMI/USB clutter on MSFS PC; trivial to scale to Dual GDU (`GDU1` + `GDU2`); local speaker/audio jack; zero GPU load on sim PC. | Requires Linux kiosk image (Wayland/Chromium), 12V→5V buck regulator, thermal management inside enclosure. |
| **B. Thin-Client USB-C / HDMI Monitor + USB Bezel MCU** | **11.6" HDMI/USB-C PCAP Panel** plugged into MSFS PC GPU + **RP2040/Teensy Bezel PCB** plugged via USB (CDC Serial / HID) into MSFS PC. | Lowest BOM cost; instant boot; zero Linux maintenance; uses MSFS PC audio directly. | Consumes an HDMI/DP port on sim PC; requires running a dedicated fullscreen browser window on second monitor; cable bundle per GDU. |
| **C. Tablet-in-Bezel Enclosure** | Existing **11" iPad / Android Tablet** slid into a custom bezel housing containing **ESP32-S3** + dual encoders + 6 tactile keys talking directly over Wi-Fi WebSocket to `@axis/bridge`. | Gorgeous high-DPI laminated screen out of the box; no display driver board needed; battery/USB-C power. | Harder to make flush panel-mount; tablet aspect ratios vary (iPad Air/Pro 11" is `~1.43:1`, slightly taller than `16:10`); sleep/charging management. |

> **Performance Note:** Because `@axis/ui` uses pure **Canvas 2D (zero WebGL)** and throttles DOM updates to `15 Hz` while keeping the PFD canvas at `60 fps`, a Raspberry Pi 5 / CM5 (or any modern x86 N100 / tablet) renders smoothly at full `60 fps`.

---

## 4. Exact Software & Network Interface Contract

Any hardware bezel controller (whether an **ESP32-S3 over Wi-Fi WebSocket**, an **RP2040 over USB-CDC Serial → `@axis/bridge`**, or a **local Python/Node daemon on a Pi**) talks directly to `@axis/bridge`:

### 4.1 WebSocket Connection
- **URL:** `ws://<SIM_PC_IP>:18116/ws?display=GDU1` (or `GDU2` for second unit)
- **Web UI URL (Kiosk Browser):** `http://<SIM_PC_IP>:18116/?display=GDU1`
- **Handshake Message (Hardware Client → Bridge):**
  ```json
  { "type": "HELLO", "displayId": "GDU1", "clientKind": "desktop_browser" }
  ```

### 4.2 Hardware Input Command Payloads (`ClientToServerMessage`)
Every physical control maps directly to an existing `DisplayCommand` wrapped in `{ "type": "COMMAND", "command": { ... } }`:

| Physical Control | Event | JSON Payload |
| --- | --- | --- |
| **Left DCK Outer** | CW / CCW `N` detents | `{ "type": "COMMAND", "command": { "type": "BEZEL_KNOB_TURN", "displayId": "GDU1", "side": "LEFT", "ring": "OUTER", "delta": 1 } }` |
| **Left DCK Inner** | CW / CCW `N` detents | `{ "type": "COMMAND", "command": { "type": "BEZEL_KNOB_TURN", "displayId": "GDU1", "side": "LEFT", "ring": "INNER", "delta": -1 } }` |
| **Left DCK Push** | Momentary click | `{ "type": "COMMAND", "command": { "type": "BEZEL_KNOB_PUSH", "displayId": "GDU1", "side": "LEFT" } }` |
| **Right DCK Outer** | CW / CCW `N` detents | `{ "type": "COMMAND", "command": { "type": "BEZEL_KNOB_TURN", "displayId": "GDU1", "side": "RIGHT", "ring": "OUTER", "delta": 1 } }` |
| **Right DCK Inner** | CW / CCW `N` detents | `{ "type": "COMMAND", "command": { "type": "BEZEL_KNOB_TURN", "displayId": "GDU1", "side": "RIGHT", "ring": "INNER", "delta": 1 } }` |
| **Right DCK Push** | Momentary click | `{ "type": "COMMAND", "command": { "type": "BEZEL_KNOB_PUSH", "displayId": "GDU1", "side": "RIGHT" } }` |
| **`BACK` Key** | Short press | `{ "type": "COMMAND", "command": { "type": "BEZEL_KEY", "displayId": "GDU1", "key": "BACK" } }` |
| **`BACK` Key** | Long press (`>= 600ms`) | `{ "type": "COMMAND", "command": { "type": "BEZEL_KEY", "displayId": "GDU1", "key": "BACK", "longPress": true } }` |
| **`MENU` Key** | Short / double press | `{ "type": "COMMAND", "command": { "type": "BEZEL_KEY", "displayId": "GDU1", "key": "MENU" } }` |
| **`EMER` Key** | Press | `{ "type": "COMMAND", "command": { "type": "BEZEL_KEY", "displayId": "GDU1", "key": "EMER" } }` |
| **`D→` Key** | Press | `{ "type": "COMMAND", "command": { "type": "BEZEL_KEY", "displayId": "GDU1", "key": "DIRECT_TO" } }` |

### 4.3 Small Software Enhancements to Pair With Hardware Bring-Up
When the hardware prototype is ready, ~3 small additions in `garmin-axis-msfs` will make physical integration seamless:
1. **URL flag `?bezel=0` in `packages/ipad-pwa/src/App.tsx`** — hides `VirtualBezel` automatically on dedicated hardware displays so the LCD fills 100% of the physical screen above the physical bezel!
2. **Distinguish Left `MENU` (PFW) vs Right `MENU` (MFW) and `DIRECT_TO` Modal over WebSocket** — currently `VirtualBezel.tsx` triggers `onOpenMfwMenu` / `onOpenDirectTo` locally; adding `side?: 'LEFT' | 'RIGHT'` on `BEZEL_KEY` (or broadcasting UI modal trigger events from bridge) lets a physical MCU open those exact overlays on the display!
3. **Optional Serial/HID Hardware Listener in `@axis/bridge`** — if using USB-CDC Serial (RP2040) instead of direct Wi-Fi WebSocket (ESP32-S3), add a tiny `packages/bridge/src/hardware/bezelSerialAdapter.ts` translating newline-delimited JSON / compact binary encoder frames into `engine.applyCommand(...)`.
4. **Hardware Brightness Sync** — expose display brightness % over WebSocket so the display's `Brightness` modal (`AxisDisplay.tsx`) and bezel keycap LED PWM stay synchronized!

---

## 5. Key Files Reference (in `garmin-axis-msfs`)

- **Bezel Layout & Controls:** [VirtualBezel.tsx](file:///C:/Users/slava/.gemini/antigravity/scratch/garmin-axis-msfs/packages/ui/src/bezel/VirtualBezel.tsx)
- **WebSocket Protocol Commands:** [commands.ts](file:///C:/Users/slava/.gemini/antigravity/scratch/garmin-axis-msfs/packages/protocol/src/commands.ts)
- **Multi-Display Topology Config:** [config.ts](file:///C:/Users/slava/.gemini/antigravity/scratch/garmin-axis-msfs/packages/protocol/src/config.ts)
- **Knob & Key State Logic:** [axisEngine.ts](file:///C:/Users/slava/.gemini/antigravity/scratch/garmin-axis-msfs/packages/core/src/engine/axisEngine.ts)
- **PWA / Kiosk Entrypoint:** [App.tsx](file:///C:/Users/slava/.gemini/antigravity/scratch/garmin-axis-msfs/packages/ipad-pwa/src/App.tsx)
- **Bridge HTTP/WS Server:** [server.ts](file:///C:/Users/slava/.gemini/antigravity/scratch/garmin-axis-msfs/packages/bridge/src/server.ts)

---

## 6. Design Workstreams for the Hardware Session

1. **Requirements Lock-In (Ask First):**
   - Single GDU (`11.6"` split PFD+MFW) vs Dual GDU (`PFD` + `MFD`)?
   - Desk stand / VESA arm / full sim cockpit instrument panel cutout?
   - Preferred architecture: **All-in-One SBC (Pi 5/CM5)** vs **HDMI/USB-C Monitor + Bezel MCU** vs **Tablet Dock**?
   - Target budget per unit and available fabrication tools (FDM/SLA 3D printer, laser cutter, desktop CNC, JLCPCB/PCBWay PCBA)?
   - Include companion **GFC 500X / GMC 507** autopilot module now or keep bezel standalone?
2. **Display & Optical Stack Selection:** Choose exact `11.6"` (or `10.1"`/`12.1"`) IPS panel + driver board + capacitive touch controller + anti-glare cover lens with exact mechanical CAD dimensions.
3. **Electrical & PCB Design (KiCad / EasyEDA):**
   - Bezel PCB holding the 2× dual-concentric encoders (exact shaft spacing & bushing height), 6× tactile switches + SMD LED backlight diffusers, 2× ambient light sensors (optional), center USB-C receptacle, and MCU (`RP2040` or `ESP32-S3`).
   - Power tree (`12V DC` barrel/Molex cockpit input → clean `5V` rail for SBC/display + `3.3V` MCU + PWM LED driver).
4. **Mechanical CAD & Enclosure Design:**
   - Front bezel face plate (recessed screen window, exact Garmin AXIS GDU 116 chamfered corners, tactile keycap plungers + light pipes, knurled aluminum/resin dual-concentric knob caps).
   - Rear housing (panel-mount flange or VESA `75×75`/`100×100` boss, SBC/driver board standoffs, thermal venting, rear power/Ethernet/audio ports).
5. **Firmware & Software Bring-Up:**
   - Quadrature decoder with debouncing & optional velocity acceleration + long-press detection (`BACK >= 600ms`).
   - WebSocket or USB-Serial transport to `@axis/bridge` + Linux kiosk auto-boot image (if SBC).
   - Complete BOM with supplier part numbers (DigiKey/Mouser/AliExpress/JLCPCB) and cost estimate.

---

## 7. Ready-to-Paste Starter Prompt for the New Session

> Read `C:\Users\slava\.gemini\antigravity\scratch\garmin-axis-msfs\docs\HARDWARE_DESIGN_HANDOFF.md`. We are starting a dedicated hardware engineering session to design physical Garmin AXIS (`GDU 116NC`) display and bezel hardware to host our `garmin-axis-msfs` flight display software. Start by asking me concise clarifying questions to lock in our requirements (architecture choice, screen size, budget, fabrication tools, mounting style, and whether to include a companion GFC 500X panel), then produce a concrete architecture recommendation, BOM, electrical schematic plan, mechanical enclosure dimensions, and firmware spec.
