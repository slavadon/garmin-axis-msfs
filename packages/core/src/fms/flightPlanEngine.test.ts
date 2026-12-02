import { describe, expect, it } from 'vitest';
import { createInitialTelemetry } from '@axis/protocol';
import {
  FlightPlanEngine,
  computeHoldEntry,
  crossTrackErrorNm,
  greatCircleDistNm,
  initialBearingDeg,
} from './flightPlanEngine.js';

describe('FlightPlanEngine & Great-Circle Nav Math', () => {
  it('computes accurate great-circle distance and bearing from KAWO to KPAE', () => {
    // KAWO (48.1608, -122.1590) -> KPAE (47.9063, -122.2815)
    const dist = greatCircleDistNm(48.1608, -122.159, 47.9063, -122.2815);
    const brg = initialBearingDeg(48.1608, -122.159, 47.9063, -122.2815);
    expect(dist).toBeGreaterThan(15.5);
    expect(dist).toBeLessThan(16.6);
    expect(brg).toBeGreaterThan(195);
    expect(brg).toBeLessThan(205);
  });

  it('computes signed cross-track error (right of course positive -> CDI deflects left)', () => {
    // Flying due north along lon -122.0 from lat 47.0 to lat 48.0
    // Aircraft is 0.5 NM east (RIGHT of northbound course)
    const xtkRight = crossTrackErrorNm(47.0, -122.0, 48.0, -122.0, 47.5, -121.988);
    expect(xtkRight).toBeGreaterThan(0.4);
    expect(xtkRight).toBeLessThan(0.6);

    const fpl = new FlightPlanEngine();
    fpl.appendWaypoint({ ident: 'ORIG', name: 'Origin', kind: 'FIX', lat: 47.0, lon: -122.0 }, 47.0, -122.0);
    fpl.appendWaypoint({ ident: 'DEST', name: 'Dest', kind: 'FIX', lat: 48.0, lon: -122.0 }, 47.0, -122.0);
    fpl.activateLeg(1, 47.5, -121.988);

    const telem = createInitialTelemetry('c172_g1000');
    telem.latDeg = 47.5;
    telem.lonDeg = -121.988; // right of course
    telem.groundSpeedKt = 110;
    telem.onGround = false;

    const st = fpl.update(telem, Date.now());
    expect(st.nav.xtkNm).toBeGreaterThan(0.4);
    expect(st.nav.cdiDeflection).toBeLessThan(0); // fly left!
    expect(st.nav.toFrom).toBe('TO');
  });

  it('automatically sequences fly-by legs and calculates VNAV TOD / VSR / VDEV', () => {
    const fpl = new FlightPlanEngine();
    fpl.appendWaypoint({ ident: 'KAWO', name: 'Arlington', kind: 'AIRPORT', lat: 48.16, lon: -122.16 }, 48.16, -122.16);
    fpl.appendWaypoint({ ident: 'STILY', name: 'STILY', kind: 'FIX', lat: 48.0, lon: -122.16, altitudeConstraintFt: 3000 }, 48.16, -122.16);
    fpl.appendWaypoint({ ident: 'KPAE', name: 'Paine', kind: 'AIRPORT', lat: 47.9, lon: -122.28, altitudeConstraintFt: 2000 }, 48.16, -122.16);
    fpl.activateLeg(1, 48.16, -122.16);

    const telem = createInitialTelemetry('c172_g1000');
    telem.onGround = false;
    telem.groundSpeedKt = 120;
    telem.indicatedAltFt = 5500;
    telem.latDeg = 48.15;
    telem.lonDeg = -122.16;

    // 9 NM north of STILY, 2500 ft above 3000 ft constraint -> needs ~7.85 NM at 3 deg -> TOD ~1.1 NM ahead
    const st1 = fpl.update(telem, 1000000);
    expect(st1.activeLegIndex).toBe(1);
    expect(st1.nav.nextConstraintIdent).toBe('STILY');
    expect(st1.nav.todDistNm).toBeGreaterThan(0);
    expect(st1.nav.vsrFpm).toBeLessThan(0);

    // Move within 0.1 NM of STILY -> automatic fly-by sequencing to KPAE!
    telem.latDeg = 48.001;
    const st2 = fpl.update(telem, 1005000);
    expect(st2.activeLegIndex).toBe(2);
    expect(st2.nav.activeIdent).toBe('KPAE');
  });

  it('supports Direct-To, OBS hold, invert, and clear', () => {
    const fpl = new FlightPlanEngine();
    fpl.directTo({ ident: 'KOSH', name: 'Wittman', kind: 'AIRPORT', lat: 43.9844, lon: -88.557 }, 43.8, -88.557);

    const telem = createInitialTelemetry('c172_g1000');
    telem.latDeg = 43.8;
    telem.lonDeg = -88.557;
    telem.groundSpeedKt = 100;
    let st = fpl.update(telem, 1000000);
    expect(st.isDirectTo).toBe(true);
    expect(st.nav.activeIdent).toBe('KOSH');
    expect(st.nav.dtkDeg).toBe(360);

    fpl.toggleObs(270);
    fpl.setObsCourse(270);
    st = fpl.update(telem, 1000000);
    expect(st.obsActive).toBe(true);
    expect(st.nav.dtkDeg).toBe(270);

    fpl.clear();
    expect(fpl.getState().waypoints).toHaveLength(0);
    expect(fpl.getState().activeLegIndex).toBe(-1);
  });

  it('computes FAA AIM 5-3-8 holding pattern entry sectors and manages hold lifecycle', () => {
    // Standard right turns, inbound 360
    expect(computeHoldEntry(360, 360, 'R')).toBe('DIRECT');
    expect(computeHoldEntry(90, 360, 'R')).toBe('DIRECT');
    expect(computeHoldEntry(140, 360, 'R')).toBe('TEARDROP');
    expect(computeHoldEntry(220, 360, 'R')).toBe('PARALLEL');
    expect(computeHoldEntry(270, 360, 'R')).toBe('PARALLEL');

    // Non-standard left turns, inbound 360
    expect(computeHoldEntry(360, 360, 'L')).toBe('DIRECT');
    expect(computeHoldEntry(220, 360, 'L')).toBe('TEARDROP');
    expect(computeHoldEntry(140, 360, 'L')).toBe('PARALLEL');

    // Hold lifecycle suspends sequencing and exits cleanly
    const fpl = new FlightPlanEngine();
    fpl.appendWaypoint({ ident: 'PAE', name: 'Paine VOR', kind: 'NAVAID', lat: 47.92, lon: -122.28 }, 48.16, -122.16);
    const uid = fpl.getState().waypoints[0].uid;
    fpl.setHold(uid, 198, 'R', 4.0, 198);
    expect(fpl.getState().hold?.entryType).toBe('DIRECT');
    expect(fpl.getState().suspended).toBe(true);

    fpl.exitHold();
    expect(fpl.getState().hold).toBeNull();
    expect(fpl.getState().suspended).toBe(false);
  });

  it('appends 3+ waypoints cleanly, inserts mid-route, and inverts order', () => {
    const fpl = new FlightPlanEngine();
    fpl.appendWaypoint({ ident: 'KAWO', name: 'Arlington', kind: 'AIRPORT', lat: 48.1608, lon: -122.159 }, 48.16, -122.16);
    fpl.appendWaypoint({ ident: 'KPAE', name: 'Paine Field', kind: 'AIRPORT', lat: 47.9063, lon: -122.2815 }, 48.16, -122.16);
    fpl.appendWaypoint({ ident: 'KSEA', name: 'Seattle-Tacoma', kind: 'AIRPORT', lat: 47.449, lon: -122.3093 }, 48.16, -122.16);
    expect(fpl.getState().waypoints.map((w) => w.ident)).toEqual(['KAWO', 'KPAE', 'KSEA']);

    fpl.insertWaypoint(1, { ident: 'S43', name: 'Harvey Field', kind: 'AIRPORT', lat: 47.907, lon: -122.104 }, 48.16, -122.16);
    expect(fpl.getState().waypoints.map((w) => w.ident)).toEqual(['KAWO', 'S43', 'KPAE', 'KSEA']);

    fpl.invert();
    expect(fpl.getState().waypoints.map((w) => w.ident)).toEqual(['KSEA', 'KPAE', 'S43', 'KAWO']);
  });

  it('computes VNAV TOD and required vertical speed (VSR) for constrained descent waypoint', () => {
    const fpl = new FlightPlanEngine();
    fpl.appendWaypoint({ ident: 'KAWO', name: 'Arlington', kind: 'AIRPORT', lat: 48.1608, lon: -122.159 }, 48.16, -122.16);
    fpl.appendWaypoint({ ident: 'KPAE', name: 'Paine Field', kind: 'AIRPORT', lat: 47.9063, lon: -122.2815 }, 48.16, -122.16);
    const kpaeUid = fpl.getState().waypoints[1].uid;
    fpl.setAltitudeConstraint(kpaeUid, 2000);
    fpl.activateLeg(1, 48.16, -122.16);

    const telem = createInitialTelemetry('c172_g1000');
    telem.onGround = false;
    telem.latDeg = 48.10;
    telem.lonDeg = -122.18;
    telem.indicatedAltFt = 5000;
    telem.groundSpeedKt = 110;
    const st = fpl.update(telem, 2000000);
    expect(st.nav.nextConstraintIdent).toBe('KPAE');
    expect(st.nav.nextConstraintAltFt).toBe(2000);
    expect(st.nav.todDistNm).not.toBeNull();
    expect(st.nav.vsrFpm).not.toBeNull();
    expect(st.nav.vsrFpm!).toBeLessThan(-100);
  });
});
