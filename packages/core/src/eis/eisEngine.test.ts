import { describe, expect, it } from 'vitest';
import { createEmptyFlightPlan, createInitialTelemetry } from '@axis/protocol';
import { AIRFRAME_PROFILES } from '../airframes/profiles.js';
import { EisEngine } from './eisEngine.js';

const C172 = {
  id: AIRFRAME_PROFILES.c172_g1000.id,
  displayName: AIRFRAME_PROFILES.c172_g1000.displayName,
  cylinders: 4,
  hasManifoldPressure: false,
  vSpeeds: AIRFRAME_PROFILES.c172_g1000.vSpeeds,
  rpmRedline: 2700,
  rpmGreenMin: 2100,
  rpmGreenMax: 2700,
  mapRedlineInHg: null,
  maxFuelPerTankGal: 26.5,
};

describe('EisEngine — Lean Assist, Fuel Computer & CAS Alerts', () => {
  it('detects First and Last cylinder peak EGT and tracks LOP ΔEGT accurately', () => {
    const eis = new EisEngine(4, 40);
    const telem = createInitialTelemetry('c172_g1000');
    const fpl = createEmptyFlightPlan();

    eis.setLeanMode('LEAN');

    // Step 1: Leaning — EGTs climb
    telem.engine.egtF = [1320, 1340, 1310, 1300];
    eis.update(telem, C172, fpl, 1000);
    telem.engine.egtF = [1420, 1450, 1400, 1380];
    eis.update(telem, C172, fpl, 2000);
    expect(eis.getState().firstPeakCyl).toBeNull();

    // Step 2: Cylinder 2 drops 20°F past 1450°F peak -> First to peak!
    telem.engine.egtF = [1440, 1430, 1425, 1410];
    eis.update(telem, C172, fpl, 3000);
    expect(eis.getState().firstPeakCyl).toBe(2);
    expect(eis.getState().cylinders[1].peaked).toBe(true);
    expect(eis.getState().cylinders[1].peakEgtF).toBe(1450);
    expect(eis.getState().cylinders[1].deltaFromPeakF).toBe(-20);

    // Step 3: Cylinder 4 peaks last
    telem.engine.egtF = [1400, 1400, 1390, 1385];
    eis.update(telem, C172, fpl, 4000);
    expect(eis.getState().lastPeakCyl).toBe(4);
    expect(eis.getState().cylinders[3].peaked).toBe(true);

    // Reset clears peak markers
    eis.resetLean();
    expect(eis.getState().firstPeakCyl).toBeNull();
    expect(eis.getState().cylinders.every((c) => !c.peaked)).toBe(true);
  });

  it('integrates fuel burn, endurance, range, and handles Full/Tabs/Delta adjustments', () => {
    const eis = new EisEngine(4, 40);
    const telem = createInitialTelemetry('c172_g1000');
    telem.engine.fuelLeftGal = 20;
    telem.engine.fuelRightGal = 20;
    telem.engine.fuelFlowGph = 9.0;
    telem.groundSpeedKt = 108;
    const fpl = createEmptyFlightPlan();

    // First tick initializes 40 gal
    eis.update(telem, C172, fpl, 1000);
    expect(eis.getState().fuel.fuelRemainingGal).toBe(40);
    expect(eis.getState().fuel.economyNmPerGal).toBe(12);
    expect(eis.getState().fuel.rangeNm).toBe(480);

    // Advance 1 second -> burns 9/3600 = 0.0025 gal
    eis.update(telem, C172, fpl, 2000);
    expect(eis.getState().fuel.fuelUsedGal).toBeGreaterThan(0);

    // Full resets to 53 gal (26.5 * 2) and used = 0
    eis.adjustFuel('FULL', telem, C172);
    expect(eis.getState().fuel.fuelRemainingGal).toBe(53);
    expect(eis.getState().fuel.fuelUsedGal).toBe(0);
  });

  it('triggers WARNING/CAUTION CAS alerts with Close (ack) and Inhibit support', () => {
    const eis = new EisEngine(4, 40);
    const telem = createInitialTelemetry('c172_g1000');
    telem.simConnected = true;
    const fpl = createEmptyFlightPlan();
    telem.engine.rpm = 2200;
    telem.engine.oilPressPsi = 18; // WARNING!
    telem.engine.fuelLeftGal = 2;
    telem.engine.fuelRightGal = 2; // LOW FUEL CAUTION!

    let res = eis.update(telem, C172, fpl, 1000);
    expect(res.alerts.some((a) => a.id === 'OIL_PRESS_LOW' && a.severity === 'WARNING' && !a.acknowledged)).toBe(true);
    expect(res.alerts.some((a) => a.id === 'LOW_FUEL' && a.severity === 'CAUTION')).toBe(true);

    eis.acknowledgeAll();
    res = eis.update(telem, C172, fpl, 2000);
    expect(res.alerts.every((a) => a.acknowledged)).toBe(true);

    eis.inhibitAlert('LOW_FUEL');
    res = eis.update(telem, C172, fpl, 3000);
    expect(res.alerts.some((a) => a.id === 'LOW_FUEL')).toBe(false);
  });
});
