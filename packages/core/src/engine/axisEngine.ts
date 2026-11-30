import {
  type AxisState,
  type AxisSystemConfig,
  type CdiSource,
  type DisplayCommand,
  type DisplayId,
  type DisplayRuntimeState,
  type SimTelemetry,
  type TransponderMode,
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
  | { type: 'AP_MASTER_SET'; engaged: boolean }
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
      displays: buildDisplayStates(config),
      alerts: [],
    };
  }

  public getState(): AxisState {
    return this.state;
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
    this.state.flightPlan = this.fpl.update(telemetry, this.state.serverTimeMs);

    // Sync selectedCourseDeg to active GPS DTK when not in OBS mode
    if (
      this.state.cdiSource === 'GPS' &&
      !this.state.flightPlan.obsActive &&
      this.state.flightPlan.nav.dtkDeg !== null
    ) {
      this.state.bugs.selectedCourseDeg = this.state.flightPlan.nav.dtkDeg;
    }

    const fplChanged =
      prevLegIdx !== this.state.flightPlan.activeLegIndex ||
      prevDis !== this.state.flightPlan.nav.disNm ||
      prevDtk !== this.state.flightPlan.nav.dtkDeg;

    const prevAlertsSig = this.state.alerts.map((a) => `${a.id}:${a.acknowledged}`).join(',');
    const prevFirstPeak = this.state.eis.firstPeakCyl;
    const prevLastPeak = this.state.eis.lastPeakCyl;
    const eisOut = this.eis.update(telemetry, this.state.airframe, this.state.flightPlan, this.state.serverTimeMs);
    this.state.eis = eisOut.eis;
    this.state.alerts = eisOut.alerts;

    // 50 Hz GFC 500 Flight Director + GSA 28 Servos
    const prevFmaSig = `${this.state.afcs.apEngaged}|${this.state.afcs.fdActive}|${this.state.afcs.lateralActive}|${this.state.afcs.lateralArmed}|${this.state.afcs.verticalActive}|${this.state.afcs.verticalArmed}|${this.state.afcs.verticalRefLabel}`;
    this.state.afcs = this.afcs.update(
      telemetry,
      this.state.bugs,
      this.state.cdiSource,
      this.state.flightPlan,
      this.state.airframe
    );
    const nextFmaSig = `${this.state.afcs.apEngaged}|${this.state.afcs.fdActive}|${this.state.afcs.lateralActive}|${this.state.afcs.lateralArmed}|${this.state.afcs.verticalActive}|${this.state.afcs.verticalArmed}|${this.state.afcs.verticalRefLabel}`;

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

    return prevConnected !== telemetry.simConnected || alertsChanged || fplChanged || eisChanged || afcsChanged || timerSecChanged;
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
              this.emitSimWrite({ type: 'ALT_BUG_SET', altitudeFt: nextAlt });
            } else {
              const nextHdg = wrapHeading(this.state.bugs.selectedHeadingDeg + steps);
              this.state.bugs.selectedHeadingDeg = nextHdg;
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
              if (this.state.flightPlan.obsActive) {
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
        this.emitSimWrite({ type: 'HDG_BUG_SET', headingDeg: nextHdg });
        break;
      }

      case 'BUG_SYNC_HDG': {
        const synced = wrapHeading(this.state.telemetry.headingMagDeg);
        this.state.bugs.selectedHeadingDeg = synced;
        this.emitSimWrite({ type: 'HDG_BUG_SET', headingDeg: synced });
        break;
      }

      case 'BUG_SET_ALT': {
        const nextAlt = clamp(Math.round(command.altitudeFt / 100) * 100, 0, 25000);
        this.state.bugs.selectedAltitudeFt = nextAlt;
        this.emitSimWrite({ type: 'ALT_BUG_SET', altitudeFt: nextAlt });
        break;
      }

      case 'BUG_SET_CRS': {
        this.state.bugs.selectedCourseDeg = wrapHeading(command.courseDeg);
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
        this.state.afcs = this.afcs.toggleAp(this.state.telemetry);
        this.state.afcs = this.afcs.update(
          this.state.telemetry,
          this.state.bugs,
          this.state.cdiSource,
          this.state.flightPlan,
          this.state.airframe
        );
        if (this.state.config.afcsMode === 'axis_servos') {
          this.emitSimWrite({ type: 'AP_MASTER_SET', engaged: false });
        } else {
          this.emitSimWrite({ type: 'AP_MASTER_SET', engaged: this.state.afcs.apEngaged });
        }
        break;
      }

      case 'AFCS_TOGGLE_YD': {
        this.state.afcs = this.afcs.toggleYd();
        break;
      }

      case 'AFCS_TOGGLE_FD': {
        this.state.afcs = this.afcs.toggleFd(this.state.telemetry);
        this.state.afcs = this.afcs.update(
          this.state.telemetry,
          this.state.bugs,
          this.state.cdiSource,
          this.state.flightPlan,
          this.state.airframe
        );
        break;
      }

      case 'AFCS_PRESS_LVL': {
        this.state.afcs = this.afcs.pressLvl();
        this.state.afcs = this.afcs.update(
          this.state.telemetry,
          this.state.bugs,
          this.state.cdiSource,
          this.state.flightPlan,
          this.state.airframe
        );
        if (this.state.config.afcsMode === 'axis_servos') {
          this.emitSimWrite({ type: 'AP_MASTER_SET', engaged: false });
        }
        break;
      }

      case 'AFCS_PRESS_TOGA': {
        this.state.afcs = this.afcs.pressToga(this.state.telemetry);
        this.state.afcs = this.afcs.update(
          this.state.telemetry,
          this.state.bugs,
          this.state.cdiSource,
          this.state.flightPlan,
          this.state.airframe
        );
        break;
      }

      case 'AFCS_TOGGLE_VNAV': {
        this.state.afcs = this.afcs.toggleVnav();
        this.state.afcs = this.afcs.update(
          this.state.telemetry,
          this.state.bugs,
          this.state.cdiSource,
          this.state.flightPlan,
          this.state.airframe
        );
        break;
      }

      case 'AFCS_TOGGLE_APR': {
        this.state.afcs = this.afcs.toggleApr(this.state.cdiSource);
        this.state.afcs = this.afcs.update(
          this.state.telemetry,
          this.state.bugs,
          this.state.cdiSource,
          this.state.flightPlan,
          this.state.airframe
        );
        break;
      }

      case 'AFCS_WHEEL_STEP': {
        this.state.afcs = this.afcs.wheelStep(command.delta, this.state.bugs);
        this.state.afcs = this.afcs.update(
          this.state.telemetry,
          this.state.bugs,
          this.state.cdiSource,
          this.state.flightPlan,
          this.state.airframe
        );
        break;
      }

      case 'AFCS_SELECT_LATERAL': {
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
        break;
      }

      case 'AFCS_SELECT_VERTICAL': {
        this.state.afcs = this.afcs.selectVertical(command.mode, this.state.telemetry, this.state.bugs);
        this.state.afcs = this.afcs.update(
          this.state.telemetry,
          this.state.bugs,
          this.state.cdiSource,
          this.state.flightPlan,
          this.state.airframe
        );
        break;
      }

      case 'AFCS_SET_MODE': {
        this.state.config = { ...this.state.config, afcsMode: command.afcsMode };
        if (command.afcsMode === 'axis_servos') {
          this.emitSimWrite({ type: 'AP_MASTER_SET', engaged: false });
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
        this.fpl.directTo(
          command.waypoint,
          this.state.telemetry.latDeg,
          this.state.telemetry.lonDeg,
          command.inboundCourseDeg
        );
        this.state.cdiSource = 'GPS';
        this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        if (this.state.flightPlan.nav.dtkDeg !== null) {
          this.state.bugs.selectedCourseDeg = this.state.flightPlan.nav.dtkDeg;
        }
        break;
      }

      case 'FPL_APPEND_WAYPOINT': {
        this.fpl.appendWaypoint(command.waypoint, this.state.telemetry.latDeg, this.state.telemetry.lonDeg);
        this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        break;
      }

      case 'FPL_INSERT_WAYPOINT': {
        this.fpl.insertWaypoint(
          command.index,
          command.waypoint,
          this.state.telemetry.latDeg,
          this.state.telemetry.lonDeg
        );
        this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        break;
      }

      case 'FPL_DELETE_WAYPOINT': {
        this.fpl.deleteWaypoint(command.uid);
        this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        break;
      }

      case 'FPL_ACTIVATE_LEG': {
        this.fpl.activateLeg(command.index, this.state.telemetry.latDeg, this.state.telemetry.lonDeg);
        this.state.cdiSource = 'GPS';
        this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        break;
      }

      case 'FPL_SET_ALT_CONSTRAINT': {
        this.fpl.setAltitudeConstraint(command.uid, command.altitudeFt);
        this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        break;
      }

      case 'FPL_INVERT': {
        this.fpl.invert();
        this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        break;
      }

      case 'FPL_CLEAR': {
        this.fpl.clear();
        this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        break;
      }

      case 'FPL_TOGGLE_OBS': {
        this.fpl.toggleObs(this.state.bugs.selectedCourseDeg);
        this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        break;
      }

      case 'FPL_TOGGLE_SUSP': {
        this.fpl.toggleSusp();
        this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        break;
      }

      case 'FPL_LOAD_PROCEDURE': {
        this.fpl.loadProcedure(
          command.procedureName,
          command.waypoints,
          this.state.telemetry.latDeg,
          this.state.telemetry.lonDeg,
          command.activate
        );
        this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        break;
      }

      case 'FPL_SET_HOLD': {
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
        break;
      }

      case 'FPL_EXIT_HOLD': {
        this.fpl.exitHold();
        this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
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
        this.fpl.directTo(
          { ident: apt.ident, name: apt.name, kind: 'AIRPORT', lat: apt.lat, lon: apt.lon, elevFt: apt.elevFt },
          this.state.telemetry.latDeg,
          this.state.telemetry.lonDeg
        );
        this.state.cdiSource = 'GPS';
        this.state.flightPlan = this.fpl.update(this.state.telemetry, now);
        if (this.state.flightPlan.nav.dtkDeg !== null) {
          this.state.bugs.selectedCourseDeg = this.state.flightPlan.nav.dtkDeg;
        }
        // 2. Load CTAF/Tower into COM1 Standby
        if (apt.ctafMhz !== null) {
          const khz = Math.round(apt.ctafMhz * 1000);
          this.state.telemetry.radios.com1StandbyKhz = khz;
          this.emitSimWrite({ type: 'COM_SET_STANDBY', radio: 1, freqKhz: khz });
        }
        // 3. Couple GFC 500 AFCS to GPS + IAS @ Vg (Best Glide!)
        this.state.bugs.selectedIasKt = vg;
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
