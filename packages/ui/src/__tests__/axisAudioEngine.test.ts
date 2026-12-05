import { describe, expect, it } from 'vitest';
import {
  createDefaultConfig,
  createEmptyFlightPlan,
  createInitialEisState,
  createInitialTelemetry,
  type AxisState,
} from '@axis/protocol';
import {
  AxisAudioAlertEngine,
  DEFAULT_AXIS_AUDIO_SETTINGS,
  type AuralEvent,
} from '../audio/axisAudioEngine.js';
import type { WorldSnapshot } from '../world/worldDataStore.js';

function makeState(overrides?: Partial<AxisState>): AxisState {
  const config = createDefaultConfig('single_116nc', 'c172_g1000');
  return {
    seq: 1,
    serverTimeMs: 1_700_000_000_000,
    config,
    airframe: {
      id: 'c172_g1000',
      displayName: 'C172S',
      cylinders: 4,
      hasManifoldPressure: false,
      vSpeeds: { vs0: 40, vs1: 48, vfe: 85, vno: 129, vne: 163, vx: 62, vy: 74, vg: 68, vr: 55 },
      rpmRedline: 2700,
      rpmGreenMin: 2100,
      rpmGreenMax: 2700,
      mapRedlineInHg: null,
      maxFuelPerTankGal: 26.5,
    },
    telemetry: {
      ...createInitialTelemetry('c172_g1000'),
      onGround: false,
      iasKt: 95,
      groundSpeedKt: 95,
      indicatedAltFt: 2500,
      radarAltFt: 2000,
      verticalSpeedFpm: -500,
    },
    bugs: {
      selectedHeadingDeg: 360,
      selectedAltitudeFt: 2500,
      selectedCourseDeg: 360,
      selectedIasKt: 95,
      selectedVsFpm: -500,
      minimumsFt: null,
      baroInHg: 29.92,
      baroStd: false,
    },
    cdiSource: 'GPS',
    afcs: {
      apEngaged: true,
      ydEngaged: false,
      fdActive: true,
      lateralActive: 'GPS',
      lateralArmed: null,
      verticalActive: 'ALT',
      verticalArmed: null,
      verticalRefLabel: null,
      vnavArmed: false,
      apprArmed: false,
      espActive: false,
      uspActive: false,
      fdPitchDeg: 0,
      fdBankDeg: 0,
    },
    flightPlan: createEmptyFlightPlan(),
    eis: createInitialEisState(4, 53),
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
      bestGlideKt: 68,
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
    displays: {
      GDU1: {
        id: 'GDU1',
        role: 'PFD1',
        splitScreen: true,
        reversionary: false,
        activeMfwApp: 'MAP',
        hsiMode: '360',
        menuOpen: false,
        appsDrawerOpen: false,
        connectedClients: 1,
        leftKnobHint: { outer: 'ALT', inner: 'HDG', push: 'SYNC' },
        rightKnobHint: { outer: 'BARO', inner: 'CRS', push: 'STD' },
      },
      GDU2: {
        id: 'GDU2',
        role: 'MFD1',
        splitScreen: false,
        reversionary: false,
        activeMfwApp: 'MAP',
        hsiMode: '360',
        menuOpen: false,
        appsDrawerOpen: false,
        connectedClients: 0,
        leftKnobHint: { outer: 'RNG', inner: 'PAGE', push: 'PAN' },
        rightKnobHint: { outer: 'FMS', inner: 'CURSOR', push: 'ENT' },
      },
    },
    alerts: [],
    ...overrides,
  };
}

const emptyWorld: WorldSnapshot = {
  httpBase: 'http://127.0.0.1:18116',
  terrain: null,
  nearTerrain: null,
  navdata: { ready: true, airports: [], navaids: [], fixes: [], airspaces: [] },
  weather: [],
  traffic: [],
  version: 1,
};

describe('AxisAudioAlertEngine', () => {
  it('fires BARO Minimums once upon descending through MIN and enforces 50-ft re-arm hysteresis', () => {
    const events: AuralEvent[] = [];
    const engine = new AxisAudioAlertEngine(DEFAULT_AXIS_AUDIO_SETTINGS, (e) => events.push(e));

    const s0 = makeState();
    s0.bugs.minimumsFt = 600;
    s0.telemetry.indicatedAltFt = 1200;
    engine.update(s0, emptyWorld, 1000);

    // Descend through 600 ft -> fires once
    const s1 = makeState();
    s1.bugs.minimumsFt = 600;
    s1.telemetry.indicatedAltFt = 595;
    engine.update(s1, emptyWorld, 2000);
    expect(events.filter((e) => e.type === 'MINIMUMS')).toHaveLength(1);
    expect(events.find((e) => e.type === 'MINIMUMS')?.phrase).toBe('Minimums, Minimums');

    // Minor climb to 630 ft (< MIN+50) and dip back to 590 ft -> MUST NOT re-fire
    const s2 = makeState();
    s2.bugs.minimumsFt = 600;
    s2.telemetry.indicatedAltFt = 630;
    engine.update(s2, emptyWorld, 3000);
    s2.telemetry.indicatedAltFt = 590;
    engine.update(s2, emptyWorld, 4000);
    expect(events.filter((e) => e.type === 'MINIMUMS')).toHaveLength(1);

    // Climb above MIN+50 (680 ft) then descend again -> re-fires
    s2.telemetry.indicatedAltFt = 680;
    engine.update(s2, emptyWorld, 5000);
    s2.telemetry.indicatedAltFt = 595;
    engine.update(s2, emptyWorld, 6000);
    expect(events.filter((e) => e.type === 'MINIMUMS')).toHaveLength(2);
  });

  it('fires 500-ft AGL callout descending through 500 AGL', () => {
    const events: AuralEvent[] = [];
    const engine = new AxisAudioAlertEngine(DEFAULT_AXIS_AUDIO_SETTINGS, (e) => events.push(e));
    const s = makeState();
    s.telemetry.radarAltFt = 900;
    engine.update(s, emptyWorld, 1000);

    s.telemetry.radarAltFt = 490;
    s.telemetry.verticalSpeedFpm = -400;
    engine.update(s, emptyWorld, 2000);
    expect(events.some((e) => e.type === 'FIVE_HUNDRED' && e.phrase === 'Five Hundred')).toBe(true);
  });

  it('fires Autopilot Disconnect chime & callout on AP engaged -> disengaged transition', () => {
    const events: AuralEvent[] = [];
    const engine = new AxisAudioAlertEngine(DEFAULT_AXIS_AUDIO_SETTINGS, (e) => events.push(e));
    const s = makeState();
    s.afcs.apEngaged = true;
    engine.update(s, emptyWorld, 1000);

    s.afcs.apEngaged = false;
    engine.update(s, emptyWorld, 2000);
    expect(events.some((e) => e.type === 'AP_DISCONNECT' && e.phrase === 'Autopilot')).toBe(true);
  });

  it('fires Altitude Alerter 1000-ft approach and 200-ft deviation chimes and inhibits during GS/GP', () => {
    const events: AuralEvent[] = [];
    const engine = new AxisAudioAlertEngine(DEFAULT_AXIS_AUDIO_SETTINGS, (e) => events.push(e));
    const s = makeState();
    s.bugs.selectedAltitudeFt = 4000;
    s.telemetry.indicatedAltFt = 2500;
    engine.update(s, emptyWorld, 1000);

    // Entering within 1000 ft of 4000 ft -> ALT_APPROACH
    s.telemetry.indicatedAltFt = 3050;
    engine.update(s, emptyWorld, 2000);
    expect(events.some((e) => e.type === 'ALT_APPROACH')).toBe(true);

    // Capture 4000 ft, then deviate > 200 ft -> ALT_DEVIATION
    s.telemetry.indicatedAltFt = 3980;
    engine.update(s, emptyWorld, 3000);
    s.telemetry.indicatedAltFt = 3740;
    engine.update(s, emptyWorld, 20000);
    expect(events.some((e) => e.type === 'ALT_DEVIATION')).toBe(true);

    // On active GS -> no altitude deviation alert
    const countBefore = events.filter((e) => e.type === 'ALT_DEVIATION').length;
    s.afcs.verticalActive = 'GS';
    s.telemetry.indicatedAltFt = 3500;
    engine.update(s, emptyWorld, 45000);
    expect(events.filter((e) => e.type === 'ALT_DEVIATION')).toHaveLength(countBefore);
  });

  it('honors TAWS and Traffic inhibit switches', () => {
    const events: AuralEvent[] = [];
    const engine = new AxisAudioAlertEngine(
      { ...DEFAULT_AXIS_AUDIO_SETTINGS, inhibitTraffic: true, inhibitTaws: true },
      (e) => events.push(e)
    );
    const s = makeState();
    engine.update(s, emptyWorld, 1000);

    const worldWithTa: WorldSnapshot = {
      ...emptyWorld,
      traffic: [
        {
          id: 'N12345',
          callsign: 'N12345',
          lat: 48.0,
          lon: -122.0,
          altFt: 2500,
          relAltHundreds: 0,
          vsFpm: 0,
          trackDeg: 180,
          gsKt: 110,
          distNm: 1.0,
          brgDeg: 90,
          threat: 'TA',
        },
      ],
    };
    s.telemetry.radarAltFt = 220;
    s.telemetry.verticalSpeedFpm = -1200;
    engine.update(s, worldWithTa, 2000);
    expect(events.some((e) => e.type === 'TRAFFIC' || e.type === 'TAWS_WARNING')).toBe(false);

    // Un-inhibit -> fires immediately
    engine.setSettings({ ...DEFAULT_AXIS_AUDIO_SETTINGS, inhibitTraffic: false, inhibitTaws: false });
    engine.update(s, worldWithTa, 3000);
    expect(events.some((e) => e.type === 'TRAFFIC')).toBe(true);
    expect(events.some((e) => e.type === 'TAWS_WARNING')).toBe(true);
  });
});
