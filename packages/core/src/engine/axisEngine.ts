import {
  type AxisState,
  type AxisSystemConfig,
  type CdiSource,
  type DisplayCommand,
  type DisplayId,
  type DisplayRuntimeState,
  type FlightPlanState,
  type SimTelemetry,
  type TransponderMode,
  type WtG1000FmaPayload,
  createDefaultConfig,
  createEmptyFlightPlan,
  createInitialEisState,
  createInitialTelemetry,
} from '@axis/protocol';
import { createInitialAfcsState, Gfc500Engine } from '../afcs/gfc500Engine.js';
import { Gsa28ServoLoop } from '../afcs/gsa28Servos.js';
import { AIRFRAME_PROFILES, toAirframeSummary } from '../airframes/profiles.js';
import { EisEngine } from '../eis/eisEngine.js';
import { FlightPlanEngine } from '../fms/flightPlanEngine.js';

export type SimWriteEvent =
  | { type: 'COM_SWAP'; radio: 1 | 2 }
  | { type: 'COM_SET_STANDBY'; radio: 1 | 2; freqKhz: number }
  | { type: 'NAV_SWAP'; radio: 1 | 2 }
  | { type: 'NAV_SET_STANDBY'; radio: 1 | 2; freqKhz: number }
  | { type: 'XPDR_SET_CODE'; code: number }
  | { type: 'XPDR_SET_MODE'; mode: TransponderMode }
  | { type: 'XPDR_IDENT' }
  | { type: 'BARO_SET_INHG'; baroInHg: number }
  | { type: 'HDG_BUG_SET'; headingDeg: number }
  | { type: 'ALT_BUG_SET'; altitudeFt: number }
  | { type: 'VS_BUG_SET'; vsFpm: number }
  | { type: 'IAS_BUG_SET'; iasKt: number }
  | { type: 'CRS_BUG_SET'; radio: 1 | 2; courseDeg: number }
  | { type: 'CDI_GPS_SET'; gpsActive: boolean }
  | { type: 'AP_MASTER_SET'; engaged: boolean }
  | { type: 'AP_FD_TOGGLE' }
  | { type: 'AP_YD_TOGGLE' }
  | { type: 'AP_HDG_HOLD' }
  | { type: 'AP_NAV_HOLD' }
  | { type: 'AP_APR_HOLD' }
  | { type: 'AP_ALT_HOLD' }
  | { type: 'AP_VS_HOLD' }
  | { type: 'AP_FLC_HOLD' }
  | { type: 'AP_WING_LEVELER' }
  | { type: 'AP_TOGA' }
  | { type: 'AP_PITCH_STEP'; delta: number }
  | { type: 'SERVO_SET'; aileronCmd: number; elevatorCmd: number };

export interface AxisEngineOptions {
  config?: AxisSystemConfig;
  onSimWrite?: (event: SimWriteEvent) => void;
}

const CDI_ORDER: CdiSource[] = ['GPS', 'VOR1', 'VOR2', 'LOC1'];

function wrapHeading(deg: number): number {
  const normalized = ((Math.round(deg) % 360) + 360) % 360;
  return normalized === 0 ? 360 : normalized;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function buildDisplayStates(config: AxisSystemConfig): Record<DisplayId, DisplayRuntimeState> {
  const gdu1Cfg = config.displays.find((d) => d.id === 'GDU1') ?? {
    id: 'GDU1' as const,
    role: 'PFD1' as const,
    defaultSplit: true,
  };
  const gdu2Cfg = config.displays.find((d) => d.id === 'GDU2') ?? {
    id: 'GDU2' as const,
    role: 'MFD1' as const,
    defaultSplit: false,
  };

  return {
    GDU1: {
      id: 'GDU1',
      role: gdu1Cfg.role,
      splitScreen: gdu1Cfg.defaultSplit,
      reversionary: false,
      activeMfwApp: 'MAP',
      hsiMode: '360',
      menuOpen: false,
      appsDrawerOpen: false,
      connectedClients: 0,
      leftKnobHint: { outer: 'ALT', inner: 'HDG', push: 'SYNC HDG' },
      rightKnobHint: { outer: 'BARO', inner: 'CRS', push: 'STD BARO' },
    },
    GDU2: {
      id: 'GDU2',
      role: gdu2Cfg.role,
      splitScreen: gdu2Cfg.defaultSplit,
      reversionary: false,
      activeMfwApp: 'MAP',
      hsiMode: '360',
      menuOpen: false,
      appsDrawerOpen: false,
      connectedClients: 0,
      leftKnobHint: { outer: 'RNG', inner: 'PAGE', push: 'PAN' },
      rightKnobHint: { outer: 'FMS', inner: 'CURSOR', push: 'ENT' },
    },
  };
}

/**
 * Platform-agnostic Garmin AXIS avionics engine.
 * Owns single-source-of-truth state shared across all connected GDUs (MSFS Panels + iPads).
 */
export class AxisEngine {
  private state: AxisState;
  private readonly fpl = new FlightPlanEngine();
  private readonly afcs = new Gfc500Engine();
  private readonly servos = new Gsa28ServoLoop();
  private readonly eis: EisEngine;
  private readonly onSimWrite?: (event: SimWriteEvent) => void;
  private lastMenuPressMs: Record<DisplayId, number> = { GDU1: 0, GDU2: 0 };
  private lastTelemetryMs: number | null = null;
  private latestWtFma: WtG1000FmaPayload | null = null;
  private lastBugWriteMs = 0;
  private capturedAltHoldFt: number | null = null;

  constructor(options: AxisEngineOptions = {}) {
    const config = options.config ?? createDefaultConfig('single_116nc', 'c172_g1000');
    const profile = AIRFRAME_PROFILES[config.airframeId];
    this.onSimWrite = options.onSimWrite;
    const cylCount: 4 | 6 = profile.cylinders === 6 ? 6 : 4;
    this.eis = new EisEngine(cylCount, profile.maxFuelPerTankGal * 2);

    this.state = {
      seq: 1,
      serverTimeMs: Date.now(),
      config,
      airframe: toAirframeSummary(profile),
      telemetry: createInitialTelemetry(config.airframeId),
      bugs: {
        selectedHeadingDeg: 360,
        selectedAltitudeFt: 3500,
        selectedCourseDeg: 360,
        selectedIasKt: profile.vSpeeds.vy,
        selectedVsFpm: 500,
        minimumsFt: null,
        baroInHg: 29.92,
        baroStd: false,
      },
      cdiSource: 'GPS',
      afcs: createInitialAfcsState(),
      flightPlan: createEmptyFlightPlan(),
      eis: createInitialEisState(cylCount, profile.maxFuelPerTankGal * 2),
      audio: {
        com1Mic: true,
        com2Mic: false,
        com1Mon: true,
        com2Mon: false,
        nav1Mon: false,
        nav2Mon: false,
        mkrMute: false,
        splitCom: false,
        icsIsolate: 'ALL',
      },
      smartGlide: {
        active: false,
        targetIdent: null,
        targetName: null,
        distNm: null,
        brgDeg: null,
        bestGlideKt: profile.vSpeeds.vg,
        ctafMhz: null,
        marginFt: null,
      },
      pfwOptions: {
        bearing1Source: 'OFF',
        bearing2Source: 'OFF',
        hsiMapInset: true,
        timerRunning: false,
        timerMode: 'UP',
        timerElapsedSec: 0,
        timerTargetSec: 300,
      },
      wtSync: {
        connected: false,
        active: false,
        syncMode: 'auto',
        unit: 'none',
        enhancementsVer: null,
        lastSyncMs: null,
      },
      displays: buildDisplayStates(config),
      alerts: [],
    };
  }

  public getState(): AxisState {
    return this.state;
  }

  public setWtG1000Status(connected: boolean, unit: 'none' | 'mfd' | 'pfd', enhancementsVer: number | null): AxisState {
    const syncMode = this.state.wtSync?.syncMode ?? 'auto';
    const active = connected && syncMode === 'auto';
    this.state.wtSync = {
      connected,
      active,
      syncMode,
      unit: connected ? unit : 'none',
      enhancementsVer: connected ? enhancementsVer : null,
      lastSyncMs: connected ? Date.now() : this.state.wtSync?.lastSyncMs ?? null,
    };
    if (!connected) {
      this.latestWtFma = null;
    }
    this.bumpSeq();
    return this.state;
  }

  public ingestWtFlightPlan(flightPlan: FlightPlanState): AxisState {
    if (this.state.wtSync) {
      this.state.wtSync.lastSyncMs = Date.now();
    }
    if (this.state.wtSync?.active) {
      // Sanitize WT G1000 NXi flight-plan edge cases:
      // 1) Sentinel vertical deviation (e.g. 2^53 / MAX_SAFE_INTEGER when VNAV inactive)
      const nav = { ...flightPlan.nav };
      if (nav.vertDevFt !== null && (!Number.isFinite(nav.vertDevFt) || Math.abs(nav.vertDevFt) > 50000)) {
        nav.vertDevFt = null;
        nav.vdiDeflection = null;
      }
      // 2) Suppress spurious TOD 0.0NM on the ground or with zero VSR & no vertical deviation
      if (
        this.state.telemetry.onGround ||
        (nav.todDistNm !== null && nav.todDistNm <= 0 && nav.vertDevFt === null && !nav.vsrFpm)
      ) {
        nav.todDistNm = null;
      }
      // 3) Empty flight plan must not show a phantom 360° DTK or activeIdent
      if (flightPlan.waypoints.length === 0 || flightPlan.activeLegIndex < 0) {
        nav.dtkDeg = null;
        nav.activeIdent = null;
      }
      // 4) Only treat a HOLD as active if the CURRENT active leg is the hold (not an inactive missed-approach HOLD at the tail!)
      const activeWp =
        flightPlan.activeLegIndex >= 0 && flightPlan.activeLegIndex < flightPlan.waypoints.length
          ? flightPlan.waypoints[flightPlan.activeLegIndex]
          : null;
      const sanitizedHold =
        flightPlan.hold &&
        activeWp &&
        (activeWp.uid === flightPlan.hold.waypointUid ||
          activeWp.ident.toUpperCase() === 'HOLD' ||
          activeWp.legRole === 'MAHP')
          ? flightPlan.hold
          : null;

      this.state.flightPlan = {
        ...flightPlan,
        hold: sanitizedHold,
        nav,
      };
      if (this.state.cdiSource === 'GPS' && !flightPlan.obsActive && nav.dtkDeg !== null) {
        this.state.bugs.selectedCourseDeg = wrapHeading(nav.dtkDeg);
      }
      this.bumpSeq();
    }
    return this.state;
  }

  public ingestWtFma(fma: WtG1000FmaPayload): AxisState {
    this.latestWtFma = fma;
    if (this.state.wtSync) {
      this.state.wtSync.lastSyncMs = Date.now();
    }
    if (this.state.wtSync?.active) {
      if (fma.cdiSource) {
        this.state.cdiSource = fma.cdiSource;
      }
      this.applySyncedAfcsState(this.state.telemetry);
      this.bumpSeq();
    }
    return this.state;
  }

  private applySyncedAfcsState(telemetry: SimTelemetry): void {
    const ap = telemetry.simAp;
    const wt = this.latestWtFma;
    if (!ap && !wt) return;

    const apEngaged = ap ? ap.apMaster : (wt?.apEngaged ?? this.state.afcs.apEngaged);
    const fdActive = ap ? (ap.fdActive || ap.apMaster) : (wt?.fdActive ?? this.state.afcs.fdActive);
    const ydEngaged = ap ? ap.ydActive : (wt?.ydEngaged ?? this.state.afcs.ydEngaged);

    // Derive lateral active from WT FMA (authoritative) or SimConnect flags
    let lateralActive = wt?.lateralActive ?? '';
    if (!lateralActive && ap) {
      if (ap.aprLock) lateralActive = ap.gpsDrivesNav1 ? 'GPS' : 'LOC';
      else if (ap.navLock) lateralActive = ap.gpsDrivesNav1 ? 'GPS' : (telemetry.radios.nav1HasLoc ? 'LOC' : 'VOR');
      else if (ap.hdgLock) lateralActive = 'HDG';
      else if (ap.wingLeveler) lateralActive = 'LVL';
      else lateralActive = 'ROL';
    }
    if (!lateralActive) lateralActive = 'ROL';

    let verticalActive = wt?.verticalActive ?? '';
    if (!verticalActive && ap) {
      if (ap.flcLock) verticalActive = 'IAS';
      else if (ap.vsLock) verticalActive = 'VS';
      else if (ap.altLock) verticalActive = 'ALT';
      else verticalActive = 'PIT';
    }
    if (!verticalActive) verticalActive = 'PIT';

    const vsFpm = ap ? Math.round(ap.selectedVsFpm / 50) * 50 : this.state.bugs.selectedVsFpm;
    const iasKt = ap ? Math.round(ap.selectedIasKt) : this.state.bugs.selectedIasKt;
    const altFt = ap ? Math.round(ap.selectedAltFt / 100) * 100 : this.state.bugs.selectedAltitudeFt;

    // Latch actual holding altitude when entering ALT/ALTV so dialing a new preselector (e.g. 2000FT before TOD)
    // does NOT overwrite the green active ALT hold reference on the scoreboard (Garmin AXIS Guide 190-03123).
    if (verticalActive === 'ALT' || verticalActive === 'ALTV') {
      if (this.capturedAltHoldFt === null && telemetry.simConnected) {
        this.capturedAltHoldFt =
          Math.abs(telemetry.indicatedAltFt - altFt) <= 65
            ? altFt
            : Math.round(telemetry.indicatedAltFt / 10) * 10;
      }
    } else {
      this.capturedAltHoldFt = null;
    }

    let verticalRefLabel: string | null = wt?.verticalRefLabel ?? null;
    if (!verticalRefLabel) {
      if (verticalActive === 'VS') {
        verticalRefLabel = `${vsFpm >= 0 ? '↑' : '↓'}${Math.abs(vsFpm)}FPM`;
      } else if (verticalActive === 'IAS' || verticalActive === 'FLC') {
        verticalRefLabel = `${iasKt}KT`;
      } else if (verticalActive === 'ALT' || verticalActive === 'ALTV') {
        verticalRefLabel = `${this.capturedAltHoldFt ?? altFt}FT`;
      } else if (verticalActive === 'ALTS') {
        verticalRefLabel = `${altFt}FT`;
      }
    }

    const isGlideActive = verticalActive === 'GP' || verticalActive === 'GS';
    const vertArmedParts: string[] = [];
    if (wt?.verticalArmed) {
      // Per Garmin AXIS Pilot's Guide: GP/GS ignores Selected Altitude, so suppress armed ALTS under active GP/GS
      if (!(isGlideActive && wt.verticalArmed === 'ALTS')) {
        vertArmedParts.push(wt.verticalArmed);
      }
    } else if (fdActive && verticalActive !== 'ALT' && verticalActive !== 'ALTS' && !isGlideActive) {
      vertArmedParts.push('ALTS');
    }
    if (wt?.verticalApproachArmed && !isGlideActive && !vertArmedParts.includes(wt.verticalApproachArmed)) {
      vertArmedParts.push(wt.verticalApproachArmed);
    }

    this.state.afcs = {
      apEngaged,
      ydEngaged,
      fdActive,
      lateralActive,
      lateralArmed: wt?.lateralArmed ?? null,
      verticalActive: verticalActive === 'FLC' ? 'IAS' : verticalActive,
      verticalArmed: vertArmedParts.length ? vertArmedParts.join(' ') : null,
      verticalRefLabel,
      vnavArmed: Boolean(wt?.vnavArmed),
      apprArmed: Boolean(wt?.apprArmed || ap?.aprLock),
      espActive: false,
      uspActive: false,
      fdPitchDeg: ap ? ap.fdPitchDeg : this.state.afcs.fdPitchDeg,
      fdBankDeg: ap ? ap.fdBankDeg : this.state.afcs.fdBankDeg,
    };
  }

  public setDisplayClientCount(displayId: DisplayId, count: number): void {
    const clamped = Math.max(0, count);
    this.state.displays[displayId].connectedClients = clamped;
    this.updateReversionaryState();
    this.bumpSeq();
  }

  /**
   * Ingest a 50 Hz telemetry sample from MSFS SimConnect or SyntheticSimAdapter.
   * Returns true if high-level avionics state (alerts, FMA, etc.) changed and needs a full snapshot.
   */
  public ingestTelemetry(telemetry: SimTelemetry): boolean {
    const prevConnected = this.state.telemetry.simConnected;
    this.state.telemetry = telemetry;
    this.state.serverTimeMs = Date.now();
    this.state.seq += 1;

    // Keep baro in sync when sim reports a non-zero valid altimeter setting
    if (!this.state.bugs.baroStd && telemetry.baroInHg >= 27.5 && telemetry.baroInHg <= 32.0) {
      this.state.bugs.baroInHg = Number(telemetry.baroInHg.toFixed(2));
    }

    const prevLegIdx = this.state.flightPlan.activeLegIndex;
    const prevDis = this.state.flightPlan.nav.disNm;
    const prevDtk = this.state.flightPlan.nav.dtkDeg;
    const prevBugsSig = `${this.state.bugs.selectedHeadingDeg}|${this.state.bugs.selectedAltitudeFt}|${this.state.bugs.selectedVsFpm}|${this.state.bugs.selectedIasKt}|${this.state.cdiSource}`;

    // When WT G1000 NXi plugin is active, WT is the single source of truth for flight plan & nav guidance
    if (!this.state.wtSync?.active) {
      this.state.flightPlan = this.fpl.update(telemetry, this.state.serverTimeMs);
    }

    // Sync bugs & CDI from live MSFS SimConnect Autopilot when in msfs_ap_sync mode
    const simAp = telemetry.simAp;
    const bugWriteGrace = this.state.serverTimeMs - this.lastBugWriteMs < 350;
    if (this.state.config.afcsMode === 'msfs_ap_sync' && simAp) {
      if (!bugWriteGrace) {
        if (Number.isFinite(simAp.selectedHdgDeg)) {
          this.state.bugs.selectedHeadingDeg = wrapHeading(simAp.selectedHdgDeg);
        }
        if (Number.isFinite(simAp.selectedAltFt) && simAp.selectedAltFt >= 0 && simAp.selectedAltFt <= 50000) {
          this.state.bugs.selectedAltitudeFt = Math.round(simAp.selectedAltFt / 100) * 100;
        }
        if (Number.isFinite(simAp.selectedVsFpm)) {
          this.state.bugs.selectedVsFpm = Math.round(simAp.selectedVsFpm / 50) * 50;
        }
        if (Number.isFinite(simAp.selectedIasKt) && simAp.selectedIasKt > 30) {
          this.state.bugs.selectedIasKt = Math.round(simAp.selectedIasKt);
        }
      }
      if (!this.latestWtFma?.cdiSource) {
        if (simAp.gpsDrivesNav1) {
          this.state.cdiSource = 'GPS';
        } else if (this.state.cdiSource === 'GPS') {
          this.state.cdiSource = telemetry.radios.nav1HasLoc ? 'LOC1' : 'VOR1';
        }
      }
    }

    // Sync selectedCourseDeg to active GPS DTK when not in OBS mode (or NAV1/NAV2 OBS when on VOR/LOC)
    if (
      this.state.cdiSource === 'GPS' &&
      !this.state.flightPlan.obsActive &&
      this.state.flightPlan.nav.dtkDeg !== null
    ) {
      this.state.bugs.selectedCourseDeg = wrapHeading(this.state.flightPlan.nav.dtkDeg);
    } else if (!bugWriteGrace && (this.state.cdiSource === 'VOR1' || this.state.cdiSource === 'LOC1')) {
      this.state.bugs.selectedCourseDeg = wrapHeading(telemetry.radios.nav1ObsDeg);
    } else if (!bugWriteGrace && this.state.cdiSource === 'VOR2') {
      this.state.bugs.selectedCourseDeg = wrapHeading(telemetry.radios.nav2ObsDeg);
    }

    const fplChanged =
      prevLegIdx !== this.state.flightPlan.activeLegIndex ||
      prevDis !== this.state.flightPlan.nav.disNm ||
      prevDtk !== this.state.flightPlan.nav.dtkDeg;
    const bugsChanged =
      prevBugsSig !==
      `${this.state.bugs.selectedHeadingDeg}|${this.state.bugs.selectedAltitudeFt}|${this.state.bugs.selectedVsFpm}|${this.state.bugs.selectedIasKt}|${this.state.cdiSource}`;

    const prevAlertsSig = this.state.alerts.map((a) => `${a.id}:${a.acknowledged}`).join(',');
    const prevFirstPeak = this.state.eis.firstPeakCyl;
    const prevLastPeak = this.state.eis.lastPeakCyl;
    const eisOut = this.eis.update(telemetry, this.state.airframe, this.state.flightPlan, this.state.serverTimeMs);
    this.state.eis = eisOut.eis;
    this.state.alerts = eisOut.alerts;

    // 50 Hz AFCS: sync directly from SimConnect + WT G1000 NXi FMA in msfs_ap_sync mode,
    // or run standalone GFC 500 + GSA 28 Servos in Mock / axis_servos mode.
    const prevFmaSig = `${this.state.afcs.apEngaged}|${this.state.afcs.ydEngaged}|${this.state.afcs.fdActive}|${this.state.afcs.lateralActive}|${this.state.afcs.lateralArmed}|${this.state.afcs.verticalActive}|${this.state.afcs.verticalArmed}|${this.state.afcs.verticalRefLabel}`;
    if (this.state.config.afcsMode === 'msfs_ap_sync' && (simAp || this.latestWtFma)) {
      this.applySyncedAfcsState(telemetry);
    } else {
      this.state.afcs = this.afcs.update(
        telemetry,
        this.state.bugs,
        this.state.cdiSource,
        this.state.flightPlan,
        this.state.airframe
      );
    }
    const nextFmaSig = `${this.state.afcs.apEngaged}|${this.state.afcs.ydEngaged}|${this.state.afcs.fdActive}|${this.state.afcs.lateralActive}|${this.state.afcs.lateralArmed}|${this.state.afcs.verticalActive}|${this.state.afcs.verticalArmed}|${this.state.afcs.verticalRefLabel}`;

    const dtSec =
      this.lastTelemetryMs !== null ? Math.max(0.005, Math.min(0.1, (this.state.serverTimeMs - this.lastTelemetryMs) / 1000)) : 0.02;
    this.lastTelemetryMs = this.state.serverTimeMs;

    // Advance PFW Quick/User Timer when running
    let timerSecChanged = false;
    if (this.state.pfwOptions.timerRunning) {
      const prevWhole = Math.floor(this.state.pfwOptions.timerElapsedSec);
      this.state.pfwOptions.timerElapsedSec += dtSec;
      if (
        this.state.pfwOptions.timerMode === 'DOWN' &&
        this.state.pfwOptions.timerElapsedSec >= this.state.pfwOptions.timerTargetSec
      ) {
        this.state.pfwOptions.timerElapsedSec = this.state.pfwOptions.timerTargetSec;
        this.state.pfwOptions.timerRunning = false;
        timerSecChanged = true;
      } else if (Math.floor(this.state.pfwOptions.timerElapsedSec) !== prevWhole) {
        timerSecChanged = true;
      }
    }

    if (this.state.config.afcsMode === 'axis_servos' && this.state.afcs.apEngaged && !telemetry.onGround) {
      const servoOut = this.servos.step(this.state.afcs, telemetry, dtSec);
      if (servoOut) {
        this.emitSimWrite({
          type: 'SERVO_SET',
          aileronCmd: servoOut.aileronCmd,
          elevatorCmd: servoOut.elevatorCmd,
        });
      }
    } else {
      this.servos.reset();
    }

    const nextAlertsSig = this.state.alerts.map((a) => `${a.id}:${a.acknowledged}`).join(',');
    const alertsChanged = prevAlertsSig !== nextAlertsSig;
    const eisChanged = prevFirstPeak !== this.state.eis.firstPeakCyl || prevLastPeak !== this.state.eis.lastPeakCyl;
    const afcsChanged = prevFmaSig !== nextFmaSig;

    return prevConnected !== telemetry.simConnected || alertsChanged || fplChanged || bugsChanged || eisChanged || afcsChanged || timerSecChanged;
  }

  public applyCommand(command: DisplayCommand): AxisState {
    const now = Date.now();

    switch (command.type) {
      case 'DISPLAY_TOGGLE_SPLIT': {
        const disp = this.state.displays[command.displayId];
        disp.splitScreen = !disp.splitScreen;
        break;
      }

      case 'DISPLAY_SET_APP': {
        const disp = this.state.displays[command.displayId];
        disp.activeMfwApp = command.app;
        disp.appsDrawerOpen = false;
        disp.menuOpen = false;
        break;
      }

      case 'DISPLAY_TOGGLE_HSI_MODE': {
        const disp = this.state.displays[command.displayId];
        disp.hsiMode = command.mode ?? (disp.hsiMode === '360' ? 'ARC' : '360');
        break;
      }

      case 'BEZEL_KEY': {
        const disp = this.state.displays[command.displayId];
        if (command.key === 'BACK') {
          if (command.longPress) {
            disp.splitScreen = !disp.splitScreen;
          } else if (disp.appsDrawerOpen || disp.menuOpen) {
            disp.appsDrawerOpen = false;
            disp.menuOpen = false;
          } else {
            disp.activeMfwApp = 'MAP';
          }
        } else if (command.key === 'MENU') {
          const isDouble = now - this.lastMenuPressMs[command.displayId] < 450;
          this.lastMenuPressMs[command.displayId] = now;
          if (isDouble) {
            disp.appsDrawerOpen = !disp.appsDrawerOpen;
            disp.menuOpen = false;
          } else {
            disp.menuOpen = !disp.menuOpen;
            disp.appsDrawerOpen = false;
          }
        } else if (command.key === 'EMER') {
          disp.activeMfwApp = 'EMER';
          if (disp.role === 'PFD1' && !disp.splitScreen) {
            disp.splitScreen = true;
          }
        } else if (command.key === 'DIRECT_TO') {
          disp.activeMfwApp = 'FPL';
          if (disp.role === 'PFD1' && !disp.splitScreen) {
            disp.splitScreen = true;
          }
        }
        break;
      }

      case 'BEZEL_KNOB_TURN': {
        const disp = this.state.displays[command.displayId];
        const steps = Math.trunc(command.delta);
        if (steps === 0) break;

        if (disp.role === 'PFD1' || disp.role === 'PFD2' || disp.reversionary) {
          if (command.side === 'LEFT') {
            if (command.ring === 'OUTER') {
              const nextAlt = clamp(this.state.bugs.selectedAltitudeFt + steps * 100, 0, 25000);
              this.state.bugs.selectedAltitudeFt = nextAlt;
              this.lastBugWriteMs = now;
              this.emitSimWrite({ type: 'ALT_BUG_SET', altitudeFt: nextAlt });
            } else {
              const nextHdg = wrapHeading(this.state.bugs.selectedHeadingDeg + steps);
              this.state.bugs.selectedHeadingDeg = nextHdg;
              this.lastBugWriteMs = now;
              this.emitSimWrite({ type: 'HDG_BUG_SET', headingDeg: nextHdg });
            }
          } else {
            if (command.ring === 'OUTER') {
              this.state.bugs.baroStd = false;
              const nextBaro = Number(clamp(this.state.bugs.baroInHg + steps * 0.01, 28.0, 31.0).toFixed(2));
              this.state.bugs.baroInHg = nextBaro;
              this.emitSimWrite({ type: 'BARO_SET_INHG', baroInHg: nextBaro });
            } else {
              const nextCrs = wrapHeading(this.state.bugs.selectedCourseDeg + steps);
              this.state.bugs.selectedCourseDeg = nextCrs;
              this.lastBugWriteMs = now;
              if (this.state.cdiSource === 'VOR2') {
                this.emitSimWrite({ type: 'CRS_BUG_SET', radio: 2, courseDeg: nextCrs });
              } else if (this.state.cdiSource !== 'GPS') {
                this.emitSimWrite({ type: 'CRS_BUG_SET', radio: 1, courseDeg: nextCrs });
              }
              if (this.state.flightPlan.obsActive && !this.state.wtSync?.active) {
                this.fpl.setObsCourse(nextCrs);
                this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
              }
            }
          }
        }
        break;
      }

      case 'BEZEL_KNOB_PUSH': {
        const disp = this.state.displays[command.displayId];
        if (disp.role === 'PFD1' || disp.role === 'PFD2' || disp.reversionary) {
          if (command.side === 'LEFT') {
            const synced = wrapHeading(this.state.telemetry.headingMagDeg);
            this.state.bugs.selectedHeadingDeg = synced;
            this.lastBugWriteMs = now;
            this.emitSimWrite({ type: 'HDG_BUG_SET', headingDeg: synced });
          } else {
            this.toggleStdBaro();
          }
        }
        break;
      }

      case 'BUG_SET_HDG': {
        const nextHdg = wrapHeading(command.headingDeg);
        this.state.bugs.selectedHeadingDeg = nextHdg;
        this.lastBugWriteMs = now;
        this.emitSimWrite({ type: 'HDG_BUG_SET', headingDeg: nextHdg });
        break;
      }

      case 'BUG_SYNC_HDG': {
        const synced = wrapHeading(this.state.telemetry.headingMagDeg);
        this.state.bugs.selectedHeadingDeg = synced;
        this.lastBugWriteMs = now;
        this.emitSimWrite({ type: 'HDG_BUG_SET', headingDeg: synced });
        break;
      }

      case 'BUG_SET_ALT': {
        const nextAlt = clamp(Math.round(command.altitudeFt / 100) * 100, 0, 25000);
        this.state.bugs.selectedAltitudeFt = nextAlt;
        this.lastBugWriteMs = now;
        this.emitSimWrite({ type: 'ALT_BUG_SET', altitudeFt: nextAlt });
        break;
      }

      case 'BUG_SET_CRS': {
        const nextCrs = wrapHeading(command.courseDeg);
        this.state.bugs.selectedCourseDeg = nextCrs;
        this.lastBugWriteMs = now;
        if (this.state.cdiSource === 'VOR2') {
          this.emitSimWrite({ type: 'CRS_BUG_SET', radio: 2, courseDeg: nextCrs });
        } else if (this.state.cdiSource !== 'GPS') {
          this.emitSimWrite({ type: 'CRS_BUG_SET', radio: 1, courseDeg: nextCrs });
        }
        break;
      }

      case 'BUG_SET_BARO': {
        this.state.bugs.baroStd = false;
        const nextBaro = Number(clamp(command.baroInHg, 28.0, 31.0).toFixed(2));
        this.state.bugs.baroInHg = nextBaro;
        this.emitSimWrite({ type: 'BARO_SET_INHG', baroInHg: nextBaro });
        break;
      }

      case 'BUG_TOGGLE_STD_BARO': {
        this.toggleStdBaro();
        break;
      }

      case 'BUG_SET_MINIMUMS': {
        this.state.bugs.minimumsFt =
          command.minimumsFt !== null ? clamp(Math.round(command.minimumsFt / 10) * 10, 0, 18000) : null;
        break;
      }

      case 'PFW_SET_OPTIONS': {
        this.state.pfwOptions = { ...this.state.pfwOptions, ...command.patch };
        break;
      }

      case 'TIMER_ACTION': {
        if (command.action === 'START_STOP') {
          this.state.pfwOptions.timerRunning = !this.state.pfwOptions.timerRunning;
        } else if (command.action === 'RESET') {
          this.state.pfwOptions.timerRunning = false;
          this.state.pfwOptions.timerElapsedSec = 0;
        } else if (command.action === 'SET_DOWN') {
          this.state.pfwOptions.timerMode = 'DOWN';
          this.state.pfwOptions.timerTargetSec = Math.max(10, command.targetSec ?? 300);
          this.state.pfwOptions.timerElapsedSec = 0;
          this.state.pfwOptions.timerRunning = true;
        }
        break;
      }

      case 'CDI_CYCLE_SOURCE': {
        if (command.source) {
          this.state.cdiSource = command.source;
        } else {
          const idx = CDI_ORDER.indexOf(this.state.cdiSource);
          this.state.cdiSource = CDI_ORDER[(idx + 1) % CDI_ORDER.length];
        }
        if (this.state.config.afcsMode === 'msfs_ap_sync' && !this.state.wtSync?.active) {
          this.emitSimWrite({ type: 'CDI_GPS_SET', gpsActive: this.state.cdiSource === 'GPS' });
        }
        break;
      }

      case 'COM_SWAP': {
        const r = this.state.telemetry.radios;
        if (command.radio === 1) {
          const tmp = r.com1ActiveKhz;
          r.com1ActiveKhz = r.com1StandbyKhz;
          r.com1StandbyKhz = tmp;
        } else {
          const tmp = r.com2ActiveKhz;
          r.com2ActiveKhz = r.com2StandbyKhz;
          r.com2StandbyKhz = tmp;
        }
        this.emitSimWrite({ type: 'COM_SWAP', radio: command.radio });
        break;
      }

      case 'COM_SET_STANDBY': {
        const freq = clamp(Math.round(command.freqKhz), 118000, 136975);
        if (command.radio === 1) {
          this.state.telemetry.radios.com1StandbyKhz = freq;
        } else {
          this.state.telemetry.radios.com2StandbyKhz = freq;
        }
        this.emitSimWrite({ type: 'COM_SET_STANDBY', radio: command.radio, freqKhz: freq });
        break;
      }

      case 'NAV_SWAP': {
        const r = this.state.telemetry.radios;
        if (command.radio === 1) {
          const tmp = r.nav1ActiveKhz;
          r.nav1ActiveKhz = r.nav1StandbyKhz;
          r.nav1StandbyKhz = tmp;
        } else {
          const tmp = r.nav2ActiveKhz;
          r.nav2ActiveKhz = r.nav2StandbyKhz;
          r.nav2StandbyKhz = tmp;
        }
        this.emitSimWrite({ type: 'NAV_SWAP', radio: command.radio });
        break;
      }

      case 'NAV_SET_STANDBY': {
        const freq = clamp(Math.round(command.freqKhz), 108000, 117950);
        if (command.radio === 1) {
          this.state.telemetry.radios.nav1StandbyKhz = freq;
        } else {
          this.state.telemetry.radios.nav2StandbyKhz = freq;
        }
        this.emitSimWrite({ type: 'NAV_SET_STANDBY', radio: command.radio, freqKhz: freq });
        break;
      }

      case 'XPDR_SET_CODE': {
        const code = clamp(Math.round(command.code), 0, 7777);
        this.state.telemetry.radios.xpdrCode = code;
        this.emitSimWrite({ type: 'XPDR_SET_CODE', code });
        break;
      }

      case 'XPDR_SET_MODE': {
        this.state.telemetry.radios.xpdrMode = command.mode;
        this.emitSimWrite({ type: 'XPDR_SET_MODE', mode: command.mode });
        break;
      }

      case 'XPDR_IDENT': {
        this.state.telemetry.radios.xpdrIdent = true;
        this.emitSimWrite({ type: 'XPDR_IDENT' });
        break;
      }

      case 'AFCS_TOGGLE_AP': {
        if (this.state.config.afcsMode === 'msfs_ap_sync') {
          // When WT G1000 NXi plugin is synced, @axis/bridge forwards AFCS_TOGGLE_AP via Coherent GT
          // SimVar.SetSimVarValue('K:AP_MASTER', 'Number', 0) — identical to the cockpit AP bezel button.
          if (!this.state.wtSync?.active) {
            this.emitSimWrite({ type: 'AP_MASTER_SET', engaged: !this.state.afcs.apEngaged });
          }
        } else {
          this.state.afcs = this.afcs.toggleAp(this.state.telemetry);
          this.state.afcs = this.afcs.update(
            this.state.telemetry,
            this.state.bugs,
            this.state.cdiSource,
            this.state.flightPlan,
            this.state.airframe
          );
          this.emitSimWrite({ type: 'AP_MASTER_SET', engaged: false });
        }
        break;
      }

      case 'AFCS_TOGGLE_YD': {
        if (this.state.config.afcsMode === 'msfs_ap_sync') {
          this.emitSimWrite({ type: 'AP_YD_TOGGLE' });
        } else {
          this.state.afcs = this.afcs.toggleYd();
        }
        break;
      }

      case 'AFCS_TOGGLE_FD': {
        if (this.state.config.afcsMode === 'msfs_ap_sync') {
          this.emitSimWrite({ type: 'AP_FD_TOGGLE' });
        } else {
          this.state.afcs = this.afcs.toggleFd(this.state.telemetry);
          this.state.afcs = this.afcs.update(
            this.state.telemetry,
            this.state.bugs,
            this.state.cdiSource,
            this.state.flightPlan,
            this.state.airframe
          );
        }
        break;
      }

      case 'AFCS_PRESS_LVL': {
        if (this.state.config.afcsMode === 'msfs_ap_sync') {
          this.emitSimWrite({ type: 'AP_MASTER_SET', engaged: true });
          this.emitSimWrite({ type: 'AP_WING_LEVELER' });
        } else {
          this.state.afcs = this.afcs.pressLvl();
          this.state.afcs = this.afcs.update(
            this.state.telemetry,
            this.state.bugs,
            this.state.cdiSource,
            this.state.flightPlan,
            this.state.airframe
          );
          this.emitSimWrite({ type: 'AP_MASTER_SET', engaged: false });
        }
        break;
      }

      case 'AFCS_PRESS_TOGA': {
        if (this.state.config.afcsMode === 'msfs_ap_sync') {
          this.emitSimWrite({ type: 'AP_TOGA' });
        } else {
          this.state.afcs = this.afcs.pressToga(this.state.telemetry);
          this.state.afcs = this.afcs.update(
            this.state.telemetry,
            this.state.bugs,
            this.state.cdiSource,
            this.state.flightPlan,
            this.state.airframe
          );
        }
        break;
      }

      case 'AFCS_TOGGLE_VNAV': {
        if (this.state.config.afcsMode !== 'msfs_ap_sync') {
          this.state.afcs = this.afcs.toggleVnav();
          this.state.afcs = this.afcs.update(
            this.state.telemetry,
            this.state.bugs,
            this.state.cdiSource,
            this.state.flightPlan,
            this.state.airframe
          );
        }
        // In msfs_ap_sync mode, @axis/bridge forwards AFCS_TOGGLE_VNAV directly to WT G1000 NXi (VNV key)
        break;
      }

      case 'AFCS_TOGGLE_APR': {
        if (this.state.config.afcsMode === 'msfs_ap_sync') {
          this.emitSimWrite({ type: 'AP_APR_HOLD' });
        } else {
          this.state.afcs = this.afcs.toggleApr(this.state.cdiSource);
          this.state.afcs = this.afcs.update(
            this.state.telemetry,
            this.state.bugs,
            this.state.cdiSource,
            this.state.flightPlan,
            this.state.airframe
          );
        }
        break;
      }

      case 'AFCS_WHEEL_STEP': {
        if (this.state.config.afcsMode === 'msfs_ap_sync') {
          this.lastBugWriteMs = now;
          if (this.state.afcs.verticalActive === 'VS') {
            const nextVs = clamp(this.state.bugs.selectedVsFpm + command.delta * 100, -2500, 2500);
            this.state.bugs.selectedVsFpm = nextVs;
            this.emitSimWrite({ type: 'VS_BUG_SET', vsFpm: nextVs });
          } else if (this.state.afcs.verticalActive === 'IAS') {
            // Nose-up wheel decreases IAS target; nose-down increases IAS target (Garmin GFC convention)
            const nextIas = clamp(this.state.bugs.selectedIasKt - command.delta, 55, 180);
            this.state.bugs.selectedIasKt = nextIas;
            this.emitSimWrite({ type: 'IAS_BUG_SET', iasKt: nextIas });
          } else {
            this.emitSimWrite({ type: 'AP_PITCH_STEP', delta: command.delta });
          }
        } else {
          this.state.afcs = this.afcs.wheelStep(command.delta, this.state.bugs);
          this.state.afcs = this.afcs.update(
            this.state.telemetry,
            this.state.bugs,
            this.state.cdiSource,
            this.state.flightPlan,
            this.state.airframe
          );
        }
        break;
      }

      case 'AFCS_SELECT_LATERAL': {
        if (this.state.config.afcsMode === 'msfs_ap_sync') {
          if (command.mode === 'HDG' || command.mode === 'TRK') {
            this.emitSimWrite({ type: 'AP_HDG_HOLD' });
          } else if (command.mode === 'GPS' || command.mode === 'NAV') {
            this.emitSimWrite({ type: 'AP_NAV_HOLD' });
          } else if (command.mode === 'ROL') {
            this.emitSimWrite({ type: 'AP_WING_LEVELER' });
          }
        } else {
          this.state.afcs = this.afcs.selectLateral(
            command.mode,
            this.state.cdiSource,
            this.state.flightPlan,
            this.state.telemetry
          );
          this.state.afcs = this.afcs.update(
            this.state.telemetry,
            this.state.bugs,
            this.state.cdiSource,
            this.state.flightPlan,
            this.state.airframe
          );
        }
        break;
      }

      case 'AFCS_SELECT_VERTICAL': {
        if (this.state.config.afcsMode === 'msfs_ap_sync') {
          if (command.mode === 'ALT') {
            this.emitSimWrite({ type: 'AP_ALT_HOLD' });
          } else if (command.mode === 'VS') {
            const curVs = Math.round(this.state.telemetry.verticalSpeedFpm / 100) * 100;
            this.state.bugs.selectedVsFpm = curVs;
            this.lastBugWriteMs = now;
            this.emitSimWrite({ type: 'AP_VS_HOLD' });
            this.emitSimWrite({ type: 'VS_BUG_SET', vsFpm: curVs });
          } else if (command.mode === 'IAS') {
            const curIas = Math.max(55, Math.round(this.state.telemetry.iasKt));
            this.state.bugs.selectedIasKt = curIas;
            this.lastBugWriteMs = now;
            this.emitSimWrite({ type: 'AP_FLC_HOLD' });
            this.emitSimWrite({ type: 'IAS_BUG_SET', iasKt: curIas });
          }
        } else {
          this.state.afcs = this.afcs.selectVertical(command.mode, this.state.telemetry, this.state.bugs);
          this.state.afcs = this.afcs.update(
            this.state.telemetry,
            this.state.bugs,
            this.state.cdiSource,
            this.state.flightPlan,
            this.state.airframe
          );
        }
        break;
      }

      case 'AFCS_SET_MODE': {
        this.state.config = { ...this.state.config, afcsMode: command.afcsMode };
        if (command.afcsMode === 'axis_servos') {
          this.emitSimWrite({ type: 'AP_MASTER_SET', engaged: false });
        }
        break;
      }

      case 'WT_SET_SYNC_MODE': {
        const connected = this.state.wtSync?.connected ?? false;
        this.state.wtSync = {
          connected,
          active: connected && command.mode === 'auto',
          syncMode: command.mode,
          unit: this.state.wtSync?.unit ?? 'none',
          enhancementsVer: this.state.wtSync?.enhancementsVer ?? null,
          lastSyncMs: this.state.wtSync?.lastSyncMs ?? null,
        };
        if (command.mode === 'standalone') {
          this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        }
        break;
      }

      case 'FPL_LOAD_WT_PROCEDURE':
      case 'FPL_ACTIVATE_VTF':
      case 'FPL_ACTIVATE_MISSED_APPROACH': {
        // Executed authoritatively by WT G1000 NXi plugin via @axis/bridge;
        // fallback local behavior if WT plugin is offline:
        if (!this.state.wtSync?.active && command.type === 'FPL_ACTIVATE_VTF') {
          const fafIdx = this.state.flightPlan.waypoints.findIndex((w) => w.legRole === 'FAF');
          if (fafIdx >= 0) {
            this.fpl.activateLeg(fafIdx, this.state.telemetry.latDeg, this.state.telemetry.lonDeg);
            this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
          }
        } else if (!this.state.wtSync?.active && command.type === 'FPL_ACTIVATE_MISSED_APPROACH') {
          const maIdx = this.state.flightPlan.waypoints.findIndex((w) => w.legRole === 'MAHP');
          if (maIdx >= 0) {
            this.fpl.activateLeg(maIdx, this.state.telemetry.latDeg, this.state.telemetry.lonDeg);
            this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
          }
        }
        break;
      }

      case 'ALERT_ACK_ALL': {
        this.eis.acknowledgeAll();
        this.state.alerts = this.state.alerts.map((a) => ({ ...a, acknowledged: true }));
        break;
      }

      case 'ALERT_INHIBIT': {
        this.eis.inhibitAlert(command.alertId);
        this.state.alerts = this.state.alerts.filter((a) => a.id !== command.alertId);
        break;
      }

      case 'EIS_SET_LEAN_MODE': {
        this.state.eis = this.eis.setLeanMode(command.mode);
        break;
      }

      case 'EIS_RESET_LEAN': {
        this.state.eis = this.eis.resetLean();
        break;
      }

      case 'EIS_FUEL_SET': {
        this.state.eis = this.eis.adjustFuel(
          command.action,
          this.state.telemetry,
          this.state.airframe,
          command.deltaGal ?? 0
        );
        break;
      }

      case 'FPL_DIRECT_TO': {
        this.state.cdiSource = 'GPS';
        if (!this.state.wtSync?.active) {
          this.fpl.directTo(
            command.waypoint,
            this.state.telemetry.latDeg,
            this.state.telemetry.lonDeg,
            command.inboundCourseDeg
          );
          this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
          if (this.state.flightPlan.nav.dtkDeg !== null) {
            this.state.bugs.selectedCourseDeg = this.state.flightPlan.nav.dtkDeg;
          }
        }
        break;
      }

      case 'FPL_APPEND_WAYPOINT': {
        if (!this.state.wtSync?.active) {
          this.fpl.appendWaypoint(command.waypoint, this.state.telemetry.latDeg, this.state.telemetry.lonDeg);
          this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        }
        break;
      }

      case 'FPL_INSERT_WAYPOINT': {
        if (!this.state.wtSync?.active) {
          this.fpl.insertWaypoint(
            command.index,
            command.waypoint,
            this.state.telemetry.latDeg,
            this.state.telemetry.lonDeg
          );
          this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        }
        break;
      }

      case 'FPL_DELETE_WAYPOINT': {
        if (!this.state.wtSync?.active) {
          this.fpl.deleteWaypoint(command.uid);
          this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        }
        break;
      }

      case 'FPL_ACTIVATE_LEG': {
        this.state.cdiSource = 'GPS';
        if (!this.state.wtSync?.active) {
          this.fpl.activateLeg(command.index, this.state.telemetry.latDeg, this.state.telemetry.lonDeg);
          this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        }
        break;
      }

      case 'FPL_SET_ALT_CONSTRAINT': {
        if (!this.state.wtSync?.active) {
          this.fpl.setAltitudeConstraint(command.uid, command.altitudeFt);
          this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        }
        break;
      }

      case 'FPL_INVERT': {
        if (!this.state.wtSync?.active) {
          this.fpl.invert();
          this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        }
        break;
      }

      case 'FPL_CLEAR': {
        if (!this.state.wtSync?.active) {
          this.fpl.clear();
          this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        }
        break;
      }

      case 'FPL_TOGGLE_OBS': {
        if (!this.state.wtSync?.active) {
          this.fpl.toggleObs(this.state.bugs.selectedCourseDeg);
          this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        }
        break;
      }

      case 'FPL_TOGGLE_SUSP': {
        if (!this.state.wtSync?.active) {
          this.fpl.toggleSusp();
          this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        }
        break;
      }

      case 'FPL_LOAD_PROCEDURE': {
        if (!this.state.wtSync?.active) {
          this.fpl.loadProcedure(
            command.procedureName,
            command.waypoints,
            this.state.telemetry.latDeg,
            this.state.telemetry.lonDeg,
            command.activate
          );
          this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        }
        break;
      }

      case 'FPL_SET_HOLD': {
        if (!this.state.wtSync?.active) {
          const track =
            this.state.telemetry.groundSpeedKt > 10
              ? this.state.telemetry.trackTrueDeg
              : this.state.telemetry.headingMagDeg;
          this.fpl.setHold(
            command.uid,
            command.inboundCourseDeg,
            command.turnDirection,
            command.legDistNm ?? 4.0,
            track
          );
          this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        }
        break;
      }

      case 'FPL_EXIT_HOLD': {
        if (!this.state.wtSync?.active) {
          this.fpl.exitHold();
          this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        }
        break;
      }

      case 'AUDIO_SET': {
        const next = { ...this.state.audio, ...command.patch };
        if (command.patch.com1Mic) {
          next.com2Mic = false;
          next.com1Mon = true;
        } else if (command.patch.com2Mic) {
          next.com1Mic = false;
          next.com2Mon = true;
        }
        this.state.audio = next;
        break;
      }

      case 'SMART_GLIDE_ACTIVATE': {
        const apt = command.airport;
        const vg = this.state.airframe.vSpeeds.vg;
        this.state.smartGlide = {
          active: true,
          targetIdent: apt.ident,
          targetName: apt.name,
          distNm: apt.distNm,
          brgDeg: apt.brgDeg,
          bestGlideKt: vg,
          ctafMhz: apt.ctafMhz,
          marginFt: apt.marginFt,
        };
        // 1. Direct-To optimal reachable airport
        this.state.cdiSource = 'GPS';
        if (!this.state.wtSync?.active) {
          this.fpl.directTo(
            { ident: apt.ident, name: apt.name, kind: 'AIRPORT', lat: apt.lat, lon: apt.lon, elevFt: apt.elevFt },
            this.state.telemetry.latDeg,
            this.state.telemetry.lonDeg
          );
          this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
          if (this.state.flightPlan.nav.dtkDeg !== null) {
            this.state.bugs.selectedCourseDeg = this.state.flightPlan.nav.dtkDeg;
          }
        }
        // 2. Load CTAF/Tower into COM1 Standby
        if (apt.ctafMhz !== null) {
          const khz = Math.round(apt.ctafMhz * 1000);
          this.state.telemetry.radios.com1StandbyKhz = khz;
          this.emitSimWrite({ type: 'COM_SET_STANDBY', radio: 1, freqKhz: khz });
        }
        // 3. Couple AFCS to GPS + IAS @ Vg (Best Glide!)
        this.state.bugs.selectedIasKt = vg;
        this.lastBugWriteMs = now;
        if (this.state.config.afcsMode === 'msfs_ap_sync') {
          this.emitSimWrite({ type: 'CDI_GPS_SET', gpsActive: true });
          this.emitSimWrite({ type: 'AP_MASTER_SET', engaged: true });
          this.emitSimWrite({ type: 'AP_NAV_HOLD' });
          this.emitSimWrite({ type: 'AP_FLC_HOLD' });
          this.emitSimWrite({ type: 'IAS_BUG_SET', iasKt: vg });
        } else {
          if (!this.state.afcs.apEngaged) {
            this.afcs.toggleAp(this.state.telemetry);
          }
          this.afcs.selectLateral('GPS', 'GPS', this.state.flightPlan, this.state.telemetry);
          this.afcs.selectVertical('IAS', this.state.telemetry, this.state.bugs);
          this.state.bugs.selectedIasKt = vg;
          this.state.afcs = this.afcs.update(
            this.state.telemetry,
            this.state.bugs,
            this.state.cdiSource,
            this.state.flightPlan,
            this.state.airframe
          );
        }
        break;
      }

      case 'SMART_GLIDE_DEACTIVATE': {
        this.state.smartGlide = {
          ...this.state.smartGlide,
          active: false,
          targetIdent: null,
          targetName: null,
          distNm: null,
          brgDeg: null,
          ctafMhz: null,
          marginFt: null,
        };
        break;
      }

      case 'SYSTEM_SET_CONFIG': {
        const nextTopology = command.topology ?? this.state.config.topology;
        const nextAirframe = command.airframeId ?? this.state.config.airframeId;
        const nextConfig = createDefaultConfig(nextTopology, nextAirframe);
        const profile = AIRFRAME_PROFILES[nextAirframe];
        const prevClients1 = this.state.displays.GDU1.connectedClients;
        const prevClients2 = this.state.displays.GDU2.connectedClients;
        this.state.config = nextConfig;
        this.state.airframe = toAirframeSummary(profile);
        this.state.eis = this.eis.resetForAirframe(
          profile.cylinders === 6 ? 6 : 4,
          profile.maxFuelPerTankGal * 2
        );
        this.state.displays = buildDisplayStates(nextConfig);
        this.state.displays.GDU1.connectedClients = prevClients1;
        this.state.displays.GDU2.connectedClients = prevClients2;
        this.updateReversionaryState();
        break;
      }
    }

    this.bumpSeq();
    return this.state;
  }

  private toggleStdBaro(): void {
    this.state.bugs.baroStd = !this.state.bugs.baroStd;
    if (this.state.bugs.baroStd) {
      this.state.bugs.baroInHg = 29.92;
      this.emitSimWrite({ type: 'BARO_SET_INHG', baroInHg: 29.92 });
    }
  }

  private updateReversionaryState(): void {
    const isDual = this.state.config.topology === 'dual_pfd_mfd';
    const gdu1Online = this.state.displays.GDU1.connectedClients > 0;
    const gdu2Online = this.state.displays.GDU2.connectedClients > 0;

    // Guide p.63: If GDU1 fails/disconnects in dual display setup while GDU2 is active,
    // GDU2 enters Reversionary Mode (split PFW + EIS + MFW).
    const gdu2Rev = isDual && !gdu1Online && gdu2Online;
    this.state.displays.GDU2.reversionary = gdu2Rev;
    if (gdu2Rev) {
      this.state.displays.GDU2.splitScreen = true;
    }
  }

  private bumpSeq(): void {
    this.state.seq += 1;
    this.state.serverTimeMs = Date.now();
  }

  private emitSimWrite(event: SimWriteEvent): void {
    this.onSimWrite?.(event);
  }
}
