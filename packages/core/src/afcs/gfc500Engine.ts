import type {
  AfcsFmaState,
  AirframeLimitsSummary,
  BugsState,
  CdiSource,
  FlightPlanState,
  SimTelemetry,
} from '@axis/protocol';
import { signedAngleDiffDeg } from '../fms/flightPlanEngine.js';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function createInitialAfcsState(): AfcsFmaState {
  return {
    apEngaged: false,
    ydEngaged: false,
    fdActive: false,
    lateralActive: 'ROL',
    lateralArmed: null,
    verticalActive: 'PIT',
    verticalArmed: 'ALTS',
    verticalRefLabel: null,
    vnavArmed: false,
    apprArmed: false,
    espActive: false,
    uspActive: false,
    fdPitchDeg: 0,
    fdBankDeg: 0,
  };
}

/**
 * Pure TypeScript Garmin GFC 500 AFCS & Flight Director Guidance Computer.
 * Implements authentic lateral/vertical mode transitions, ALTS auto-capture,
 * GPS/NAV intercept & XTK tracking, IAS/FLC speed hold, VNAV VPTH descent,
 * LPV GP approach capture, LVL recovery, TO/GA, and ESP/USP protections.
 */
export class Gfc500Engine {
  private state: AfcsFmaState = createInitialAfcsState();
  private rollHoldDeg = 0;
  private pitchHoldDeg = 0;
  private altHoldFt = 3500;

  public getState(): AfcsFmaState {
    return this.state;
  }

  public toggleAp(telemetry: SimTelemetry): AfcsFmaState {
    this.state.apEngaged = !this.state.apEngaged;
    if (this.state.apEngaged) {
      if (!this.state.fdActive) {
        this.state.fdActive = true;
        this.state.lateralActive = 'ROL';
        this.state.verticalActive = 'PIT';
        this.rollHoldDeg = Math.abs(telemetry.bankDeg) < 6 ? 0 : clamp(telemetry.bankDeg, -22, 22);
        this.pitchHoldDeg = clamp(telemetry.pitchDeg, -8, 12);
      }
      this.state.ydEngaged = true;
    } else {
      this.state.ydEngaged = false;
    }
    return this.state;
  }

  public toggleYd(): AfcsFmaState {
    this.state.ydEngaged = !this.state.ydEngaged;
    return this.state;
  }

  public toggleFd(telemetry: SimTelemetry): AfcsFmaState {
    if (this.state.apEngaged) {
      // Cannot turn off FD while AP is engaged on Garmin GFC 500
      return this.state;
    }
    this.state.fdActive = !this.state.fdActive;
    if (this.state.fdActive) {
      this.state.lateralActive = 'ROL';
      this.state.verticalActive = 'PIT';
      this.rollHoldDeg = Math.abs(telemetry.bankDeg) < 6 ? 0 : clamp(telemetry.bankDeg, -22, 22);
      this.pitchHoldDeg = clamp(telemetry.pitchDeg, -8, 12);
    }
    return this.state;
  }

  public pressLvl(): AfcsFmaState {
    this.state.apEngaged = true;
    this.state.fdActive = true;
    this.state.ydEngaged = true;
    this.state.lateralActive = 'LVL';
    this.state.lateralArmed = null;
    this.state.verticalActive = 'LVL';
    this.state.verticalArmed = null;
    this.state.vnavArmed = false;
    this.state.apprArmed = false;
    this.rollHoldDeg = 0;
    this.pitchHoldDeg = 0;
    return this.state;
  }

  public pressToga(telemetry: SimTelemetry): AfcsFmaState {
    this.state.fdActive = true;
    this.state.apEngaged = false;
    const isGround = telemetry.onGround;
    this.state.lateralActive = isGround ? 'TO' : 'GA';
    this.state.lateralArmed = null;
    this.state.verticalActive = isGround ? 'TO' : 'GA';
    this.state.verticalArmed = 'ALTS';
    this.state.vnavArmed = false;
    this.state.apprArmed = false;
    this.rollHoldDeg = 0;
    this.pitchHoldDeg = isGround ? 8.0 : 7.5;
    return this.state;
  }

  public selectLateral(
    mode: 'ROL' | 'HDG' | 'TRK' | 'GPS' | 'NAV',
    cdiSource: CdiSource,
    flightPlan: FlightPlanState,
    telemetry: SimTelemetry
  ): AfcsFmaState {
    this.state.fdActive = true;
    if (mode === 'NAV' || mode === 'GPS') {
      const targetMode = cdiSource === 'GPS' ? 'GPS' : cdiSource === 'LOC1' ? 'LOC' : 'VOR';
      if (this.state.lateralActive === targetMode) {
        this.state.lateralActive = 'ROL';
        this.state.lateralArmed = null;
        this.rollHoldDeg = 0;
        return this.state;
      }
      // Capture immediately if within 0.85 full-scale deflection & valid active source, else arm!
      const navCdi = cdiSource === 'VOR2' ? telemetry.radios.nav2CdiDeflection : telemetry.radios.nav1CdiDeflection;
      const canCaptureNow =
        cdiSource === 'GPS'
          ? flightPlan.nav.activeIdent !== null && Math.abs(flightPlan.nav.cdiDeflection) < 0.85
          : Math.abs(navCdi) < 0.85;
      if (canCaptureNow) {
        this.state.lateralActive = targetMode;
        this.state.lateralArmed = null;
      } else {
        this.state.lateralArmed = targetMode;
      }
      return this.state;
    }

    if (this.state.lateralActive === mode) {
      this.state.lateralActive = 'ROL';
      this.rollHoldDeg = Math.abs(telemetry.bankDeg) < 6 ? 0 : clamp(telemetry.bankDeg, -22, 22);
    } else {
      this.state.lateralActive = mode;
      if (mode === 'ROL') {
        this.rollHoldDeg = Math.abs(telemetry.bankDeg) < 6 ? 0 : clamp(telemetry.bankDeg, -22, 22);
      }
    }
    return this.state;
  }

  public selectVertical(
    mode: 'PIT' | 'VS' | 'IAS' | 'ALT',
    telemetry: SimTelemetry,
    bugs: BugsState
  ): AfcsFmaState {
    this.state.fdActive = true;
    if (this.state.verticalActive === mode && mode !== 'PIT') {
      this.state.verticalActive = 'PIT';
      this.pitchHoldDeg = clamp(telemetry.pitchDeg, -8, 12);
      return this.state;
    }
    this.state.verticalActive = mode;
    if (mode === 'ALT') {
      this.altHoldFt = Math.round(telemetry.indicatedAltFt / 10) * 10;
      this.state.verticalArmed = null;
    } else if (mode === 'VS') {
      bugs.selectedVsFpm = clamp(Math.round(telemetry.verticalSpeedFpm / 100) * 100, -2000, 2000);
      this.state.verticalArmed = 'ALTS';
    } else if (mode === 'IAS') {
      bugs.selectedIasKt = clamp(Math.round(Math.max(55, telemetry.iasKt)), 55, 160);
      this.state.verticalArmed = 'ALTS';
    } else {
      this.pitchHoldDeg = clamp(telemetry.pitchDeg, -8, 12);
      this.state.verticalArmed = 'ALTS';
    }
    return this.state;
  }

  public toggleVnav(): AfcsFmaState {
    this.state.fdActive = true;
    this.state.vnavArmed = !this.state.vnavArmed;
    if (this.state.vnavArmed && this.state.verticalActive !== 'VPTH') {
      this.state.verticalArmed = 'VNAV';
    } else if (!this.state.vnavArmed && this.state.verticalArmed === 'VNAV') {
      this.state.verticalArmed = 'ALTS';
    }
    return this.state;
  }

  public toggleApr(cdiSource: CdiSource): AfcsFmaState {
    this.state.fdActive = true;
    this.state.apprArmed = !this.state.apprArmed;
    if (this.state.apprArmed) {
      const latTarget = cdiSource === 'GPS' ? 'GPS' : 'LOC';
      if (this.state.lateralActive !== latTarget) {
        this.state.lateralArmed = latTarget;
      }
      this.state.verticalArmed = cdiSource === 'GPS' ? 'GP' : 'GS';
    } else {
      if (this.state.verticalArmed === 'GP' || this.state.verticalArmed === 'GS') {
        this.state.verticalArmed = 'ALTS';
      }
    }
    return this.state;
  }

  public wheelStep(delta: number, bugs: BugsState): AfcsFmaState {
    if (this.state.verticalActive === 'VS') {
      bugs.selectedVsFpm = clamp(bugs.selectedVsFpm + delta * 100, -2000, 2000);
    } else if (this.state.verticalActive === 'IAS') {
      // Nose UP wheel reduces target IAS (pitches up to slow down); Nose DN increases IAS!
      bugs.selectedIasKt = clamp(bugs.selectedIasKt - delta * 1, 55, 165);
    } else if (this.state.verticalActive === 'PIT' || this.state.verticalActive === 'TO' || this.state.verticalActive === 'GA') {
      this.pitchHoldDeg = clamp(this.pitchHoldDeg + delta * 0.5, -10, 14);
    }
    return this.state;
  }

  /**
   * 50 Hz Flight Director guidance solver & automatic mode capture transitions.
   */
  public update(
    telemetry: SimTelemetry,
    bugs: BugsState,
    cdiSource: CdiSource,
    flightPlan: FlightPlanState,
    airframe: AirframeLimitsSummary
  ): AfcsFmaState {
    const nav = flightPlan.nav;

    // 1. Electronic Stability & Protection (ESP) + Underspeed Protection (USP)
    const airborne = !telemetry.onGround && telemetry.iasKt > 35;
    this.state.espActive =
      airborne && !this.state.apEngaged && (Math.abs(telemetry.bankDeg) > 45 || telemetry.pitchDeg > 20 || telemetry.pitchDeg < -15);
    this.state.uspActive = airborne && telemetry.iasKt < airframe.vSpeeds.vs1 + 5;

    // 2. Automatic Lateral Armed Capture (GPS / LOC / VOR)
    if (this.state.lateralArmed === 'GPS' && cdiSource === 'GPS' && nav.activeIdent !== null) {
      if (Math.abs(nav.cdiDeflection) < 0.75) {
        this.state.lateralActive = 'GPS';
        this.state.lateralArmed = null;
      }
    } else if (
      (this.state.lateralArmed === 'LOC' && cdiSource === 'LOC1') ||
      (this.state.lateralArmed === 'VOR' && (cdiSource === 'VOR1' || cdiSource === 'VOR2'))
    ) {
      const navCdi = cdiSource === 'VOR2' ? telemetry.radios.nav2CdiDeflection : telemetry.radios.nav1CdiDeflection;
      if (Math.abs(navCdi) < 0.75) {
        this.state.lateralActive = this.state.lateralArmed;
        this.state.lateralArmed = null;
      }
    }

    // 3. Automatic Vertical Armed Capture (ALTS, VNAV -> VPTH, APR -> GP)
    const altErrToBugFt = bugs.selectedAltitudeFt - telemetry.indicatedAltFt;
    const captureBandFt = Math.max(90, Math.min(300, Math.abs(telemetry.verticalSpeedFpm) * 0.14));

    if (
      (this.state.verticalActive === 'VS' ||
        this.state.verticalActive === 'IAS' ||
        this.state.verticalActive === 'PIT' ||
        this.state.verticalActive === 'VPTH' ||
        this.state.verticalActive === 'TO' ||
        this.state.verticalActive === 'GA') &&
      Math.abs(altErrToBugFt) <= captureBandFt
    ) {
      const movingTowardBug =
        (altErrToBugFt > 0 && telemetry.verticalSpeedFpm >= -50) ||
        (altErrToBugFt < 0 && telemetry.verticalSpeedFpm <= 50) ||
        Math.abs(altErrToBugFt) < 50;
      if (movingTowardBug) {
        this.state.verticalActive = 'ALTS';
        this.altHoldFt = bugs.selectedAltitudeFt;
      }
    }

    if (this.state.verticalActive === 'ALTS' && Math.abs(this.altHoldFt - telemetry.indicatedAltFt) < 25) {
      this.state.verticalActive = 'ALT';
      this.state.verticalArmed = this.state.vnavArmed ? 'VNAV' : null;
    }

    // VNAV VPTH capture when descending toward constraint
    if (
      this.state.vnavArmed &&
      this.state.verticalActive !== 'VPTH' &&
      this.state.verticalActive !== 'GP' &&
      nav.vdiDeflection !== null &&
      bugs.selectedAltitudeFt < telemetry.indicatedAltFt - 100 &&
      Math.abs(nav.vdiDeflection) < 0.25
    ) {
      this.state.verticalActive = 'VPTH';
      this.state.verticalArmed = 'ALTS';
    }

    // APR GP capture on final LPV / LNAV+V / LNAV/VNAV leg (Guide §6: Glidepath Mode)
    const activeWp =
      flightPlan.activeLegIndex >= 0 && flightPlan.activeLegIndex < flightPlan.waypoints.length
        ? flightPlan.waypoints[flightPlan.activeLegIndex]
        : null;
    const isFinalApproachLeg =
      nav.cdiPhase === 'LPV' ||
      (nav.cdiPhase === 'LNAV' && (activeWp?.legRole === 'MAP' || activeWp?.legRole === 'FAF'));
    if (
      this.state.apprArmed &&
      this.state.verticalActive !== 'GP' &&
      isFinalApproachLeg &&
      nav.vdiDeflection !== null &&
      Math.abs(nav.vdiDeflection) < 0.3
    ) {
      this.state.verticalActive = 'GP';
      this.state.verticalArmed = null;
    }

    // 4. Lateral Flight Director Bank Command (deg, + right wing down)
    let cmdBankDeg = 0;
    // Convert true ground track to magnetic track using local magnetic variation (Guide §5: DTK is Magnetic!)
    const magVarDeg = telemetry.headingTrueDeg - telemetry.headingMagDeg;
    const trackMagDeg = ((telemetry.trackTrueDeg - magVarDeg) % 360 + 360) % 360;
    switch (this.state.lateralActive) {
      case 'HDG': {
        const err = signedAngleDiffDeg(bugs.selectedHeadingDeg, telemetry.headingMagDeg);
        cmdBankDeg = clamp(err * 1.15, -25, 25);
        break;
      }
      case 'TRK': {
        const err = signedAngleDiffDeg(bugs.selectedHeadingDeg, trackMagDeg);
        cmdBankDeg = clamp(err * 1.15, -25, 25);
        break;
      }
      case 'GPS': {
        if (nav.dtkDeg !== null) {
          // Use cdiDeflection (+1 = needle RIGHT = fly RIGHT) scaled by RNP so tracking is sign-safe
          // regardless of upstream XTK sign conventions (consistent with HSI needle!).
          const interceptDeg = clamp(nav.cdiDeflection * Math.min(45, Math.max(25, nav.rnpNm * 35)), -45, 45);
          const targetTrack = nav.dtkDeg + interceptDeg;
          const curTrack = telemetry.groundSpeedKt > 20 ? trackMagDeg : telemetry.headingMagDeg;
          const err = signedAngleDiffDeg(targetTrack, curTrack);
          cmdBankDeg = clamp(err * 1.1, -25, 25);
        }
        break;
      }
      case 'VOR':
      case 'LOC': {
        const isNav2 = cdiSource === 'VOR2';
        const cdiDefl = isNav2 ? telemetry.radios.nav2CdiDeflection : telemetry.radios.nav1CdiDeflection;
        const crsDeg = bugs.selectedCourseDeg;
        const maxIntercept = this.state.lateralActive === 'LOC' ? 30 : 40;
        const interceptDeg = clamp(cdiDefl * maxIntercept, -maxIntercept, maxIntercept);
        const targetTrack = crsDeg + interceptDeg;
        const curTrack = telemetry.groundSpeedKt > 20 ? trackMagDeg : telemetry.headingMagDeg;
        const err = signedAngleDiffDeg(targetTrack, curTrack);
        cmdBankDeg = clamp(err * 1.15, -25, 25);
        break;
      }
      case 'LVL':
      case 'TO':
      case 'GA':
        cmdBankDeg = 0;
        break;
      case 'ROL':
      default:
        cmdBankDeg = this.rollHoldDeg;
        break;
    }

    // 5. Vertical Flight Director Pitch Command (deg, + nose up)
    let cmdPitchDeg = 0;
    let refLabel: string | null = null;

    switch (this.state.verticalActive) {
      case 'ALT':
      case 'ALTS': {
        const altErr = this.altHoldFt - telemetry.indicatedAltFt;
        const targetVs = clamp(altErr * 2.5, -500, 500);
        const vsErr = targetVs - telemetry.verticalSpeedFpm;
        cmdPitchDeg = clamp(2.0 + vsErr * 0.008, -7, 10);
        refLabel = `${Math.round(this.altHoldFt)}FT`;
        break;
      }
      case 'VS': {
        const vsErr = bugs.selectedVsFpm - telemetry.verticalSpeedFpm;
        cmdPitchDeg = clamp(2.0 + vsErr * 0.008, -8, 12);
        const arrow = bugs.selectedVsFpm >= 0 ? '↑' : '↓';
        refLabel = `${arrow}${Math.abs(Math.round(bugs.selectedVsFpm))}FPM`;
        break;
      }
      case 'IAS': {
        // Pitch-for-airspeed (FLC): if faster than target IAS, pitch UP; if slower, pitch DOWN.
        // Per Garmin AXIS Pilot's Guide (Indicated Airspeed Mode): IAS will NOT climb away from a
        // lower selected altitude or descend away from a higher selected altitude.
        const iasErr = telemetry.iasKt - bugs.selectedIasKt;
        cmdPitchDeg = clamp(2.5 + iasErr * 0.38, -8, 13);
        if (altErrToBugFt > 50) {
          // Target altitude is ABOVE -> prevent descending away from bug
          cmdPitchDeg = Math.max(cmdPitchDeg, telemetry.verticalSpeedFpm < 0 ? 2.0 : 0.5);
        } else if (altErrToBugFt < -50) {
          // Target altitude is BELOW -> prevent climbing away from bug
          cmdPitchDeg = Math.min(cmdPitchDeg, telemetry.verticalSpeedFpm > 0 ? 0.5 : 2.0);
        }
        refLabel = `${Math.round(bugs.selectedIasKt)}KT`;
        break;
      }
      case 'VPTH':
      case 'GP': {
        const targetVs = nav.vsrFpm ?? -500;
        const vdevCorrection = nav.vertDevFt !== null ? clamp(-nav.vertDevFt * 1.2, -350, 350) : 0;
        const desiredVs = clamp(targetVs + vdevCorrection, -1400, 200);
        const vsErr = desiredVs - telemetry.verticalSpeedFpm;
        cmdPitchDeg = clamp(1.0 + vsErr * 0.008, -9, 8);
        refLabel = nav.nextConstraintAltFt ? `${nav.nextConstraintAltFt}FT` : '-3.0°';
        break;
      }
      case 'LVL': {
        // Recover to 0 FPM level flight
        cmdPitchDeg = clamp(2.0 - telemetry.verticalSpeedFpm * 0.008, -6, 8);
        refLabel = '0FPM';
        break;
      }
      case 'TO':
      case 'GA': {
        cmdPitchDeg = this.pitchHoldDeg;
        refLabel = `${this.pitchHoldDeg.toFixed(1)}°`;
        break;
      }
      case 'PIT':
      default: {
        cmdPitchDeg = this.pitchHoldDeg;
        refLabel = null;
        break;
      }
    }

    // USP protection overrides pitch downward to maintain safe speed margin above stall
    if (this.state.uspActive && this.state.apEngaged) {
      cmdPitchDeg = Math.min(cmdPitchDeg, 0.5);
    }

    this.state.fdBankDeg = Number(cmdBankDeg.toFixed(2));
    this.state.fdPitchDeg = Number(cmdPitchDeg.toFixed(2));
    this.state.verticalRefLabel = refLabel;

    return this.state;
  }
}
