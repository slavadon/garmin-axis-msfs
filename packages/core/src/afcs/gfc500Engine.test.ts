import { describe, expect, it } from 'vitest';
import { createEmptyFlightPlan, createInitialTelemetry } from '@axis/protocol';
import { AIRFRAME_PROFILES, toAirframeSummary } from '../airframes/profiles.js';
import { Gfc500Engine } from './gfc500Engine.js';
import { Gsa28ServoLoop } from './gsa28Servos.js';

const C172 = toAirframeSummary(AIRFRAME_PROFILES.c172_g1000);

describe('Gfc500Engine & Gsa28ServoLoop', () => {
  it('commands correct bank for HDG intercept and transitions VS -> ALTS -> ALT smoothly', () => {
    const afcs = new Gfc500Engine();
    const telem = createInitialTelemetry('c172_g1000');
    telem.onGround = false;
    telem.iasKt = 100;
    telem.headingMagDeg = 360;
    telem.indicatedAltFt = 2500;
    telem.verticalSpeedFpm = 500;
    const bugs = {
      selectedHeadingDeg: 90,
      selectedAltitudeFt: 3500,
      selectedCourseDeg: 360,
      selectedIasKt: 74,
      selectedVsFpm: 500,
      minimumsFt: null,
      baroInHg: 29.92,
      baroStd: false,
    };
    const fpl = createEmptyFlightPlan();

    afcs.toggleAp(telem);
    afcs.selectLateral('HDG', 'GPS', fpl, telem);
    afcs.selectVertical('VS', telem, bugs);
    bugs.selectedVsFpm = 600;

    // Right turn toward 090 from 360 -> positive right bank capped at +25 deg
    let st = afcs.update(telem, bugs, 'GPS', fpl, C172);
    expect(st.apEngaged).toBe(true);
    expect(st.ydEngaged).toBe(true);
    expect(st.lateralActive).toBe('HDG');
    expect(st.verticalActive).toBe('VS');
    expect(st.verticalRefLabel).toBe('↑600FPM');
    expect(st.fdBankDeg).toBe(25);

    // Climb into capture band (3420 ft toward 3500 ft) -> captures ALTS!
    telem.indicatedAltFt = 3430;
    st = afcs.update(telem, bugs, 'GPS', fpl, C172);
    expect(st.verticalActive).toBe('ALTS');

    // Reach 3490 ft -> settles into ALT hold!
    telem.indicatedAltFt = 3490;
    st = afcs.update(telem, bugs, 'GPS', fpl, C172);
    expect(st.verticalActive).toBe('ALT');
    expect(st.verticalRefLabel).toBe('3500FT');
  });

  it('engages blue LVL mode to recover wings level and 0 FPM, and drives GSA 28 PID servos', () => {
    const afcs = new Gfc500Engine();
    const servos = new Gsa28ServoLoop();
    const telem = createInitialTelemetry('c172_g1000');
    telem.onGround = false;
    telem.iasKt = 95;
    telem.bankDeg = 35; // steep right bank!
    telem.pitchDeg = -6;
    telem.verticalSpeedFpm = -800;

    const bugs = {
      selectedHeadingDeg: 360,
      selectedAltitudeFt: 3500,
      selectedCourseDeg: 360,
      selectedIasKt: 74,
      selectedVsFpm: 0,
      minimumsFt: null,
      baroInHg: 29.92,
      baroStd: false,
    };
    const fpl = createEmptyFlightPlan();

    afcs.pressLvl();
    const st = afcs.update(telem, bugs, 'GPS', fpl, C172);
    expect(st.lateralActive).toBe('LVL');
    expect(st.verticalActive).toBe('LVL');
    expect(st.fdBankDeg).toBe(0);
    expect(st.fdPitchDeg).toBeGreaterThan(2); // pitch UP to arrest -800 FPM descent!

    const cmd = servos.step(st, telem, 0.02);
    expect(cmd).not.toBeNull();
    expect(cmd!.aileronCmd).toBeLessThan(0); // roll LEFT back to wings level!
    expect(cmd!.elevatorCmd).toBeGreaterThan(0); // pull UP back to level flight!
  });

  it('arms and auto-captures VNAV VPTH descent path', () => {
    const afcs = new Gfc500Engine();
    const telem = createInitialTelemetry('c172_g1000');
    telem.onGround = false;
    telem.iasKt = 110;
    telem.indicatedAltFt = 5000;
    const bugs = {
      selectedHeadingDeg: 360,
      selectedAltitudeFt: 2500,
      selectedCourseDeg: 360,
      selectedIasKt: 90,
      selectedVsFpm: 0,
      minimumsFt: null,
      baroInHg: 29.92,
      baroStd: false,
    };
    const fpl = createEmptyFlightPlan();
    fpl.nav.activeIdent = 'PAE';
    fpl.nav.nextConstraintAltFt = 2500;
    fpl.nav.vdiDeflection = 0.05; // right on VNAV glidepath!
    fpl.nav.vsrFpm = -550;
    fpl.nav.vertDevFt = -20;

    afcs.toggleAp(telem);
    afcs.selectVertical('ALT', telem, bugs);
    afcs.toggleVnav();

    const st = afcs.update(telem, bugs, 'GPS', fpl, C172);
    expect(st.verticalActive).toBe('VPTH');
    expect(st.verticalArmed).toBe('ALTS');
  });

  it('tracks magnetic DTK accurately under large magnetic variation (15°E PNW)', () => {
    const afcs = new Gfc500Engine();
    const telem = createInitialTelemetry('c172_g1000');
    telem.onGround = false;
    telem.iasKt = 100;
    telem.groundSpeedKt = 105;
    telem.headingMagDeg = 344;
    telem.headingTrueDeg = 359; // +15°E magnetic variation (KAWO/KPAE Seattle)
    telem.trackTrueDeg = 359;   // flying exact 344°M track!
    const bugs = {
      selectedHeadingDeg: 344,
      selectedAltitudeFt: 3000,
      selectedCourseDeg: 344,
      selectedIasKt: 90,
      selectedVsFpm: 0,
      minimumsFt: null,
      baroInHg: 29.92,
      baroStd: false,
    };
    const fpl = createEmptyFlightPlan();
    fpl.nav.activeIdent = 'BOCAT';
    fpl.nav.dtkDeg = 344;
    fpl.nav.xtkNm = 0;
    fpl.nav.cdiDeflection = 0;

    afcs.toggleAp(telem);
    afcs.selectLateral('GPS', 'GPS', fpl, telem);
    const st = afcs.update(telem, bugs, 'GPS', fpl, C172);
    expect(st.lateralActive).toBe('GPS');
    expect(Math.abs(st.fdBankDeg)).toBeLessThan(1.0);
  });

  it('prevents IAS mode from climbing away from a lower bug or descending away from a higher bug', () => {
    const afcs = new Gfc500Engine();
    const telem = createInitialTelemetry('c172_g1000');
    telem.onGround = false;
    telem.indicatedAltFt = 1500;
    telem.iasKt = 70; // 20 kt slower than bug
    telem.verticalSpeedFpm = -200;
    const bugs = {
      selectedHeadingDeg: 344,
      selectedAltitudeFt: 3000, // ABOVE current altitude
      selectedCourseDeg: 344,
      selectedIasKt: 90,
      selectedVsFpm: 0,
      minimumsFt: null,
      baroInHg: 29.92,
      baroStd: false,
    };
    const fpl = createEmptyFlightPlan();
    afcs.toggleAp(telem);
    afcs.selectVertical('IAS', telem, bugs);
    bugs.selectedIasKt = 90;

    const climbSt = afcs.update(telem, bugs, 'GPS', fpl, C172);
    expect(climbSt.fdPitchDeg).toBeGreaterThanOrEqual(0.5);

    // Now descending toward lower bug at high speed -> must not pitch up to climb away!
    telem.indicatedAltFt = 3500;
    telem.iasKt = 125;
    telem.verticalSpeedFpm = 300;
    bugs.selectedAltitudeFt = 2000;
    bugs.selectedIasKt = 85;
    const descSt = afcs.update(telem, bugs, 'GPS', fpl, C172);
    expect(descSt.fdPitchDeg).toBeLessThanOrEqual(0.5);
  });

  it('turns RIGHT when GPS or LOC CDI needle is deflected RIGHT (+cdiDeflection)', () => {
    const afcs = new Gfc500Engine();
    const telem = createInitialTelemetry('c172_g1000');
    telem.onGround = false;
    telem.iasKt = 95;
    telem.groundSpeedKt = 100;
    telem.headingMagDeg = 27;
    telem.headingTrueDeg = 42;
    telem.trackTrueDeg = 42; // 27°M track
    telem.radios.nav1CdiDeflection = 0.5; // LOC needle RIGHT -> fly RIGHT!
    const bugs = {
      selectedHeadingDeg: 27,
      selectedAltitudeFt: 2500,
      selectedCourseDeg: 344,
      selectedIasKt: 85,
      selectedVsFpm: 0,
      minimumsFt: null,
      baroInHg: 29.92,
      baroStd: false,
    };
    const fpl = createEmptyFlightPlan();
    fpl.nav.activeIdent = 'SAVOY';
    fpl.nav.dtkDeg = 27;
    fpl.nav.rnpNm = 1.0;
    fpl.nav.cdiDeflection = 0.4; // CDI needle RIGHT -> must command RIGHT bank (+fdBankDeg)!

    afcs.toggleAp(telem);
    afcs.selectLateral('GPS', 'GPS', fpl, telem);
    const gpsSt = afcs.update(telem, bugs, 'GPS', fpl, C172);
    expect(gpsSt.fdBankDeg).toBeGreaterThan(5);

    // Localizer tracking on LOC1 (CRS 344°, flying 344°M, needle RIGHT +0.5 -> must turn RIGHT!)
    telem.headingMagDeg = 344;
    telem.headingTrueDeg = 359;
    telem.trackTrueDeg = 359;
    afcs.selectLateral('NAV', 'LOC1', fpl, telem);
    const locSt = afcs.update(telem, bugs, 'LOC1', fpl, C172);
    expect(locSt.lateralActive).toBe('LOC');
    expect(locSt.fdBankDeg).toBeGreaterThan(5);
  });
});
