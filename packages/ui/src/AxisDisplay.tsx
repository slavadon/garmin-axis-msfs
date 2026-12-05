import { useEffect, useRef, useState } from 'preact/hooks';
import {
  type AxisState,
  type DisplayCommand,
  type DisplayId,
  createDefaultConfig,
  createEmptyFlightPlan,
  createInitialEisState,
  createInitialTelemetry,
} from '@axis/protocol';
import { CnsDataBar } from './bars/CnsDataBar.js';
import {
  AxisAudioAlertEngine,
  loadAudioSettings,
  saveAudioSettings,
  type AxisAudioSettings,
} from './audio/axisAudioEngine.js';
import { AxisSlider } from './components/AxisTouchKeyboard.js';
import { VirtualBezel } from './bezel/VirtualBezel.js';
import { EisStrip } from './eis/EisStrip.js';
import { DirectToModal } from './mfw/FplAndWptViews.js';
import { MfwPane } from './mfw/MfwPane.js';
import { AudioPanelModal } from './mfw/WeatherTrafficEmerViews.js';
import { hitTestPfw, renderPfwCanvas, type PfwDisplayPrefs, type PfwTouchTarget } from './pfw/PfwCanvas.js';
import { PfwTouchModal } from './pfw/PfwTouchModal.js';
import { AxisWsClient, type ConnectionStatus } from './transport/wsClient.js';
import { WorldDataClient, type WorldSnapshot } from './world/worldDataStore.js';
import './styles/axis.css';

export interface AxisDisplayProps {
  displayId: DisplayId;
  wsUrl: string;
  clientKind?: 'msfs_panel' | 'ipad_pwa' | 'desktop_browser';
  showVirtualBezel?: boolean;
  onStats?: (stats: { fps: number; latencyMs: number | null; status: ConnectionStatus }) => void;
}

function createBootState(): AxisState {
  const config = createDefaultConfig('single_116nc', 'c172_g1000');
  return {
    seq: 0,
    serverTimeMs: Date.now(),
    config,
    airframe: {
      id: 'c172_g1000',
      displayName: 'Cessna 172S Skyhawk (G1000)',
      cylinders: 4,
      hasManifoldPressure: false,
      vSpeeds: { vs0: 40, vs1: 48, vfe: 85, vno: 129, vne: 163, vx: 62, vy: 74, vg: 68, vr: 55 },
      rpmRedline: 2700,
      rpmGreenMin: 2100,
      rpmGreenMax: 2700,
      mapRedlineInHg: null,
      maxFuelPerTankGal: 26.5,
    },
    telemetry: createInitialTelemetry('c172_g1000'),
    bugs: {
      selectedHeadingDeg: 360,
      selectedAltitudeFt: 3500,
      selectedCourseDeg: 360,
      selectedIasKt: 74,
      selectedVsFpm: 500,
      minimumsFt: null,
      baroInHg: 29.92,
      baroStd: false,
    },
    cdiSource: 'GPS',
    afcs: {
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
        connectedClients: 0,
        leftKnobHint: { outer: 'ALT', inner: 'HDG', push: 'SYNC HDG' },
        rightKnobHint: { outer: 'BARO', inner: 'CRS', push: 'STD BARO' },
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
  };
}

function applyAuditOverrides(
  base: AxisState,
  auditScreen: string | null,
  auditState: string | null,
  displayId: DisplayId
): AxisState {
  if (auditScreen !== 'full_pfd' && !auditState) return base;
  let next: AxisState = base;

  if (auditScreen === 'full_pfd') {
    next = {
      ...next,
      displays: {
        ...next.displays,
        [displayId]: { ...next.displays[displayId], splitScreen: false },
      },
    };
  }

  if (auditState === 'reversionary') {
    next = {
      ...next,
      displays: {
        ...next.displays,
        [displayId]: { ...next.displays[displayId], reversionary: true, splitScreen: true },
      },
    };
  }

  if (auditState === 'airborne' || auditState === 'metric') {
    next = {
      ...next,
      telemetry: {
        ...next.telemetry,
        iasKt: 107,
        tasKt: 112,
        groundSpeedKt: 114,
        indicatedAltFt: 2720,
        pressureAltFt: 2700,
        radarAltFt: 2240,
        verticalSpeedFpm: -420,
        pitchDeg: -2.2,
        bankDeg: 6,
        headingMagDeg: 342,
        headingTrueDeg: 358,
        trackTrueDeg: 345,
        windDirTrueDeg: 280,
        windSpeedKt: 12,
        onGround: false,
      },
      bugs: {
        ...next.bugs,
        selectedHeadingDeg: 345,
        selectedAltitudeFt: 2000,
        selectedCourseDeg: 345,
        selectedIasKt: 105,
        selectedVsFpm: -400,
      },
      afcs: {
        ...next.afcs,
        fdActive: true,
        apEngaged: true,
        ydEngaged: true,
        lateralActive: 'GPS',
        verticalActive: 'VS',
        verticalRefLabel: '↓400FPM',
        verticalArmed: 'ALTS',
        fdPitchDeg: -2.0,
        fdBankDeg: 5.5,
      },
      flightPlan: {
        ...next.flightPlan,
        nav: {
          ...next.flightPlan.nav,
          fromIdent: 'KAWO',
          activeIdent: 'KPAE',
          dtkDeg: 183,
          brgDeg: 185,
          disNm: 14.3,
          eteSec: 465,
          etaMs: next.serverTimeMs + 465_000,
          xtkNm: 0.14,
          cdiDeflection: 0.14,
          toFrom: 'TO',
          rnpNm: 1.0,
          nextConstraintAltFt: 2000,
          vdiDeflection: 0.35,
          vsrFpm: -450,
        },
      },
    };
  } else if (auditState === 'arc') {
    next = {
      ...next,
      displays: {
        ...next.displays,
        [displayId]: { ...next.displays[displayId], hsiMode: 'ARC' },
      },
      pfwOptions: {
        ...next.pfwOptions,
        bearing1Source: 'GPS',
        bearing2Source: 'NAV1',
      },
      telemetry: {
        ...next.telemetry,
        iasKt: 112,
        tasKt: 118,
        groundSpeedKt: 120,
        indicatedAltFt: 3500,
        pressureAltFt: 3500,
        radarAltFt: 3100,
        verticalSpeedFpm: 0,
        pitchDeg: 1.5,
        bankDeg: 16,
        turnRateDegPerSec: 0, // tests aerodynamic turn-rate fallback!
        headingMagDeg: 233,
        headingTrueDeg: 249,
        trackTrueDeg: 254,
        windDirTrueDeg: 290,
        windSpeedKt: 14,
        onGround: false,
        radios: {
          ...next.telemetry.radios,
          nav1Ident: 'PAE',
          nav1ActiveKhz: 110600,
          nav1ObsDeg: 205,
        },
      },
      bugs: {
        ...next.bugs,
        selectedHeadingDeg: 250,
        selectedAltitudeFt: 3500,
        selectedCourseDeg: 240,
        selectedIasKt: 110,
      },
      flightPlan: {
        ...next.flightPlan,
        nav: {
          ...next.flightPlan.nav,
          fromIdent: 'KAWO',
          activeIdent: 'KPAE',
          dtkDeg: 240,
          brgDeg: 244,
          disNm: 14.3,
          eteSec: 430,
          etaMs: next.serverTimeMs + 430_000,
          xtkNm: 0.38,
          cdiDeflection: 0.38,
          toFrom: 'TO',
          rnpNm: 1.0,
          nextConstraintAltFt: 2500,
          vdiDeflection: 0,
          vsrFpm: null,
        },
      },
    };
  } else if (auditState === 'ils') {
    next = {
      ...next,
      cdiSource: 'LOC1',
      telemetry: {
        ...next.telemetry,
        iasKt: 88,
        tasKt: 90,
        groundSpeedKt: 86,
        indicatedAltFt: 1840,
        pressureAltFt: 1840,
        radarAltFt: 1320,
        verticalSpeedFpm: -480,
        pitchDeg: -3.0,
        bankDeg: 1.5,
        headingMagDeg: 164,
        headingTrueDeg: 180,
        trackTrueDeg: 165,
        windDirTrueDeg: 190,
        windSpeedKt: 7,
        onGround: false,
        controls: {
          ...next.telemetry.controls,
          flapsPct: 66,
          elevatorTrimPct: 18,
          aileronTrimPct: 0,
        },
        radios: {
          ...next.telemetry.radios,
          nav1ActiveKhz: 109300,
          nav1Ident: 'IPAE',
          nav1ObsDeg: 164,
          nav1HasLoc: true,
          nav1HasGs: true,
          nav1CdiDeflection: -0.18,
          nav1GsDeflection: 0.22,
        },
      },
      bugs: {
        ...next.bugs,
        selectedHeadingDeg: 164,
        selectedAltitudeFt: 2000,
        selectedCourseDeg: 164,
        selectedIasKt: 85,
      },
      afcs: {
        ...next.afcs,
        fdActive: true,
        apEngaged: true,
        ydEngaged: true,
        lateralActive: 'LOC',
        verticalActive: 'GS',
        verticalRefLabel: null,
        verticalArmed: null,
        apprArmed: true,
        fdPitchDeg: -3.2,
        fdBankDeg: 0,
      },
    };
  } else if (auditState === 'unusual') {
    next = {
      ...next,
      telemetry: {
        ...next.telemetry,
        iasKt: 158,
        tasKt: 164,
        groundSpeedKt: 160,
        indicatedAltFt: 1920,
        pressureAltFt: 1920,
        radarAltFt: 1140,
        verticalSpeedFpm: -2100,
        pitchDeg: -34,
        bankDeg: 42,
        onGround: false,
      },
      alerts: [
        {
          id: 'audit_terrain',
          severity: 'WARNING',
          message: 'TERRAIN',
          acknowledged: false,
          timestampMs: next.serverTimeMs,
        },
      ],
    };
  } else if (auditState === 'lean') {
    next = {
      ...next,
      telemetry: {
        ...next.telemetry,
        engine: {
          ...next.telemetry.engine,
          rpm: 2380,
          fuelFlowGph: 8.6,
          chtF: [302, 311, 302, 293],
          egtF: [1520, 1535, 1510, 1480],
        },
      },
      eis: {
        ...next.eis,
        leanMode: 'LEAN',
        hottestChtCyl: 2,
        hottestEgtCyl: 2,
        firstPeakCyl: 2,
        lastPeakCyl: 4,
        chtSpreadF: 18,
        egtSpreadF: 55,
        cylinders: [
          { cylIndex: 1, chtF: 302, egtF: 1520, peakEgtF: 1538, deltaFromPeakF: -18, peaked: true, peakOrder: 2 },
          { cylIndex: 2, chtF: 311, egtF: 1535, peakEgtF: 1571, deltaFromPeakF: -36, peaked: true, peakOrder: 1 },
          { cylIndex: 3, chtF: 302, egtF: 1510, peakEgtF: 1524, deltaFromPeakF: -14, peaked: true, peakOrder: 3 },
          { cylIndex: 4, chtF: 293, egtF: 1480, peakEgtF: 1570, deltaFromPeakF: -90, peaked: true, peakOrder: 4 },
        ],
      },
    };
  } else if (auditState === 'c182t') {
    next = {
      ...next,
      airframe: {
        ...next.airframe,
        id: 'c182t_g1000',
        displayName: 'Cessna 182T Skylane (AXIS)',
        cylinders: 6,
        hasManifoldPressure: true,
        rpmRedline: 2400,
        rpmGreenMin: 1800,
        rpmGreenMax: 2400,
        maxFuelPerTankGal: 44,
        vSpeeds: {
          vs0: 41,
          vs1: 50,
          vfe: 100,
          vno: 140,
          vne: 175,
          vx: 65,
          vy: 80,
          vg: 76,
          vr: 55,
        },
      },
      telemetry: {
        ...next.telemetry,
        engine: {
          ...next.telemetry.engine,
          rpm: 2350,
          manifoldPressureInHg: 23.2,
          fuelFlowGph: 13.4,
          fuelLeftGal: 34.5,
          fuelRightGal: 34.0,
          oilTempF: 192,
          oilPressPsi: 68,
          chtF: [348, 355, 362, 344, 351, 339],
          egtF: [1485, 1510, 1525, 1478, 1495, 1468],
          busVolts: 28.0,
          alternatorAmps: 38,
          batteryAmps: 2,
        },
      },
      eis: {
        ...next.eis,
        hottestChtCyl: 3,
        hottestEgtCyl: 3,
        chtSpreadF: 23,
        egtSpreadF: 57,
        cylinders: [
          { cylIndex: 1, chtF: 348, egtF: 1485, peakEgtF: null, deltaFromPeakF: null, peaked: false, peakOrder: null },
          { cylIndex: 2, chtF: 355, egtF: 1510, peakEgtF: null, deltaFromPeakF: null, peaked: false, peakOrder: null },
          { cylIndex: 3, chtF: 362, egtF: 1525, peakEgtF: null, deltaFromPeakF: null, peaked: false, peakOrder: null },
          { cylIndex: 4, chtF: 344, egtF: 1478, peakEgtF: null, deltaFromPeakF: null, peaked: false, peakOrder: null },
          { cylIndex: 5, chtF: 351, egtF: 1495, peakEgtF: null, deltaFromPeakF: null, peaked: false, peakOrder: null },
          { cylIndex: 6, chtF: 339, egtF: 1468, peakEgtF: null, deltaFromPeakF: null, peaked: false, peakOrder: null },
        ],
      },
    };
  }

  return next;
}

export function AxisDisplay({
  displayId,
  wsUrl,
  clientKind = 'desktop_browser',
  showVirtualBezel = true,
  onStats,
}: AxisDisplayProps) {
  const { auditScreen, auditState } = (() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      return { auditScreen: sp.get('auditScreen'), auditState: sp.get('auditState') };
    } catch {
      return { auditScreen: null, auditState: null };
    }
  })();

  const [state, setState] = useState<AxisState>(() => createBootState());
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [svtEnabled, setSvtEnabled] = useState<boolean>(true);
  const [mapRangeNm, setMapRangeNm] = useState<number>(12);
  const [directToOpen, setDirectToOpen] = useState<boolean>(auditScreen === 'direct_to');
  const [mfwMenuOpen, setMfwMenuOpen] = useState<boolean>(false);
  const [audioOpen, setAudioOpen] = useState<boolean>(auditScreen === 'audio');
  const [audioSettings, setAudioSettings] = useState<AxisAudioSettings>(() => loadAudioSettings());
  const audioEngineRef = useRef<AxisAudioAlertEngine | null>(null);
  if (!audioEngineRef.current) {
    audioEngineRef.current = new AxisAudioAlertEngine(audioSettings);
  }
  const updateAudioSettings = (patch: Partial<AxisAudioSettings>) => {
    setAudioSettings((prev) => {
      const next = { ...prev, ...patch };
      saveAudioSettings(next);
      audioEngineRef.current?.setSettings(next);
      return next;
    });
  };
  const triggerTestCallout = () => {
    audioEngineRef.current?.unlock();
    audioEngineRef.current?.testCallout();
  };
  const [screenCleanOpen, setScreenCleanOpen] = useState<boolean>(false);
  const [brightnessModalOpen, setBrightnessModalOpen] = useState<boolean>(false);
  const [brightnessPct, setBrightnessPct] = useState<number>(() => {
    try {
      const v = Number(window.localStorage?.getItem('axis_brightness_v1'));
      return Number.isFinite(v) && v >= 20 && v <= 100 ? v : 100;
    } catch {
      return 100;
    }
  });
  const updateBrightness = (pct: number) => {
    const clamped = Math.max(20, Math.min(100, Math.round(pct)));
    setBrightnessPct(clamped);
    try {
      window.localStorage?.setItem('axis_brightness_v1', String(clamped));
    } catch {
      // ignore storage errors
    }
  };
  const [pfwPrefs, setPfwPrefs] = useState<PfwDisplayPrefs>(() => {
    try {
      const raw = window.localStorage?.getItem('axis_pfw_prefs_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PfwDisplayPrefs>;
        return {
          altMeters: Boolean(parsed.altMeters),
          baroUnits: parsed.baroUnits === 'HPA' ? 'HPA' : 'IN',
          fdStyle: parsed.fdStyle === 'DUAL' ? 'DUAL' : 'SINGLE',
          hdgRef: parsed.hdgRef === 'TRUE' ? 'TRUE' : 'MAG',
          svtPathways: parsed.svtPathways !== false,
          aoaGauge: Boolean(parsed.aoaGauge),
          gMeter: parsed.gMeter === 'ON' || parsed.gMeter === 'OFF' ? parsed.gMeter : 'AUTO',
        };
      }
    } catch {
      // ignore storage errors in Coherent GT
    }
    return {
      altMeters: false,
      baroUnits: 'IN',
      fdStyle: 'SINGLE',
      hdgRef: 'MAG',
      svtPathways: true,
      aoaGauge: false,
      gMeter: 'AUTO',
    };
  });

  const updatePfwPrefs = (patch: Partial<PfwDisplayPrefs>) => {
    setPfwPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage?.setItem('axis_pfw_prefs_v1', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const [pfwTouchTarget, setPfwTouchTarget] = useState<Exclude<PfwTouchTarget, null | 'HSI_CENTER'> | null>(() =>
    auditScreen === 'baro_touch'
      ? 'BARO'
      : auditScreen === 'afcs_touch'
        ? 'AFCS_FMA'
        : null
  );
  const [pfwHovering, setPfwHovering] = useState<boolean>(false);
  const [world, setWorld] = useState<WorldSnapshot>({
    httpBase: '',
    terrain: null,
    nearTerrain: null,
    navdata: { ready: false, airports: [], navaids: [], fixes: [], airspaces: [] },
    weather: [],
    traffic: [],
    version: 0,
  });

  const latestStateRef = useRef<AxisState>(state);
  const latestWorldRef = useRef<WorldSnapshot>(world);
  const svtEnabledRef = useRef<boolean>(svtEnabled);
  const pfwPrefsRef = useRef<PfwDisplayPrefs>(pfwPrefs);
  const latencyMsRef = useRef<number | null>(latencyMs);
  const statusRef = useRef<ConnectionStatus>(status);
  const onStatsRef = useRef(onStats);
  const worldClientRef = useRef<WorldDataClient | null>(null);
  const wsClientRef = useRef<AxisWsClient | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Effective display state (identical to live state unless ?auditState / ?auditScreen=full_pfd is active)
  const effectiveState = applyAuditOverrides(state, auditScreen, auditState, displayId);
  const effectivePfwPrefs: PfwDisplayPrefs =
    auditState === 'metric'
      ? { altMeters: true, baroUnits: 'HPA', fdStyle: 'DUAL', hdgRef: 'TRUE', svtPathways: true, aoaGauge: true, gMeter: 'ON' }
      : pfwPrefs;

  // Keep latest refs synchronized for the 60fps Canvas 2D loop
  latestStateRef.current = effectiveState;
  latestWorldRef.current = world;
  svtEnabledRef.current = svtEnabled;
  pfwPrefsRef.current = effectivePfwPrefs;
  latencyMsRef.current = latencyMs;
  statusRef.current = status;
  onStatsRef.current = onStats;

  // Shared worldwide DEM terrain & OurAirports navdata client
  useEffect(() => {
    const wc = new WorldDataClient(wsUrl);
    worldClientRef.current = wc;
    const unsub = wc.subscribe((snap) => {
      latestWorldRef.current = snap;
      setWorld(snap);
    });
    return () => {
      unsub();
      wc.dispose();
      worldClientRef.current = null;
    };
  }, [wsUrl]);

  // Trigger terrain/navdata/weather/traffic refresh whenever aircraft moves or map range changes
  useEffect(() => {
    worldClientRef.current?.ensureFresh(
      state.telemetry.latDeg,
      state.telemetry.lonDeg,
      mapRangeNm,
      state.telemetry.indicatedAltFt
    );
  }, [state.telemetry.latDeg, state.telemetry.lonDeg, state.telemetry.indicatedAltFt, mapRangeNm]);

  // Auto-unlock Web Audio Context on first user pointer/key gesture (browser & iPad Safari requirement)
  useEffect(() => {
    const unlock = () => {
      audioEngineRef.current?.unlock();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Coherent GT-safe singleton WebSocket lifecycle
  useEffect(() => {
    let lastDomUpdateMs = 0;

    const client = new AxisWsClient({
      wsUrl,
      displayId,
      clientKind,
      onStatusChange: (nextStatus) => {
        setStatus(nextStatus);
      },
      onStateSnapshot: (nextState) => {
        latestStateRef.current = applyAuditOverrides(nextState, auditScreen, auditState, displayId);
        audioEngineRef.current?.update(nextState, latestWorldRef.current);
        setState(nextState);
        lastDomUpdateMs = performance.now();
      },
      onTelemetryFrame: (telemetry, seq, serverTimeMs) => {
        // Update Canvas ref immediately at full 50-60Hz
        const merged: AxisState = {
          ...latestStateRef.current,
          seq,
          serverTimeMs,
          telemetry,
        };
        latestStateRef.current = applyAuditOverrides(merged, auditScreen, auditState, displayId);
        audioEngineRef.current?.update(merged, latestWorldRef.current);

        // Throttle DOM/Preact re-renders (CNS bar, EIS, MFW) to ~15Hz for silky Coherent GT perf
        const now = performance.now();
        if (now - lastDomUpdateMs >= 66) {
          lastDomUpdateMs = now;
          setState(merged);
        }
      },
      onLatencyMs: (rtt) => {
        setLatencyMs(rtt);
      },
    });

    wsClientRef.current = client;
    client.connect();

    return () => {
      client.dispose();
      wsClientRef.current = null;
    };
  }, [wsUrl, displayId, clientKind]);

  // 60fps HTML5 Canvas 2D render loop for Primary Flight Window
  useEffect(() => {
    let rafId = 0;
    let frames = 0;
    let lastFpsTick = performance.now();

    const draw = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const rect = canvas.getBoundingClientRect();
        const targetW = Math.max(1, Math.floor(rect.width * dpr));
        const targetH = Math.max(1, Math.floor(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          // Use absolute setTransform (never cumulative ctx.scale) so Retina dpr=2 on iPadOS can never drift
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.save();
          try {
            renderPfwCanvas(
              ctx,
              rect.width,
              rect.height,
              latestStateRef.current,
              displayId,
              latestWorldRef.current,
              svtEnabledRef.current,
              pfwPrefsRef.current
            );
          } finally {
            ctx.restore();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
          }
        }
      }

      frames += 1;
      if (now - lastFpsTick >= 1000) {
        const fps = Math.round((frames * 1000) / (now - lastFpsTick));
        frames = 0;
        lastFpsTick = now;
        onStatsRef.current?.({ fps, latencyMs: latencyMsRef.current, status: statusRef.current });
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [displayId]);

  // Escape key closes any open modal cleanly for desktop/MSFS keyboard ergonomics
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      if (screenCleanOpen) setScreenCleanOpen(false);
      else if (brightnessModalOpen) setBrightnessModalOpen(false);
      else if (pfwTouchTarget) setPfwTouchTarget(null);
      else if (audioOpen) setAudioOpen(false);
      else if (directToOpen) setDirectToOpen(false);
      else if (mfwMenuOpen) setMfwMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screenCleanOpen, brightnessModalOpen, pfwTouchTarget, audioOpen, directToOpen, mfwMenuOpen]);

  const sendCommand = (cmd: DisplayCommand) => {
    if (cmd.type === 'BEZEL_KEY' && cmd.key === 'BACK' && !cmd.longPress) {
      if (pfwTouchTarget) {
        setPfwTouchTarget(null);
        return;
      }
      if (directToOpen) {
        setDirectToOpen(false);
        return;
      }
      if (mfwMenuOpen) {
        setMfwMenuOpen(false);
        return;
      }
    }
    wsClientRef.current?.sendCommand(cmd);
  };

  const handlePfwClick = (ev: MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const hit = hitTestPfw(ev.clientX - rect.left, ev.clientY - rect.top, rect.width, rect.height);
    if (!hit) return;
    if (hit === 'HSI_CENTER') {
      sendCommand({ type: 'DISPLAY_TOGGLE_HSI_MODE', displayId });
      return;
    }
    setPfwTouchTarget(hit);
  };

  const handlePfwMove = (ev: MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const hit = hitTestPfw(ev.clientX - rect.left, ev.clientY - rect.top, rect.width, rect.height);
    setPfwHovering(hit !== null);
  };

  // Tactile mouse-wheel tuning directly on PFD ALT / HDG / CRS / BARO / IAS boxes (MSFS cockpit ergonomics!)
  const handlePfwWheel = (ev: WheelEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const hit = hitTestPfw(ev.clientX - rect.left, ev.clientY - rect.top, rect.width, rect.height);
    if (!hit || hit === 'HSI_CENTER' || hit === 'AFCS_FMA') return;
    ev.preventDefault();
    const dir = ev.deltaY < 0 ? 1 : -1;
    const bugs = effectiveState.bugs;
    if (hit === 'ALT_BUG') {
      const step = ev.shiftKey ? 1000 : 100;
      sendCommand({
        type: 'BUG_SET_ALT',
        altitudeFt: Math.max(-1000, Math.min(30000, Math.round(bugs.selectedAltitudeFt + dir * step))),
      });
    } else if (hit === 'HDG_PILL') {
      const step = ev.shiftKey ? 5 : 1;
      const next = (((Math.round(bugs.selectedHeadingDeg + dir * step) % 360) + 360) % 360) || 360;
      sendCommand({ type: 'BUG_SET_HDG', headingDeg: next });
    } else if (hit === 'DTK_PILL') {
      const step = ev.shiftKey ? 5 : 1;
      const next = (((Math.round(bugs.selectedCourseDeg + dir * step) % 360) + 360) % 360) || 360;
      sendCommand({ type: 'BUG_SET_CRS', courseDeg: next });
    } else if (hit === 'BARO') {
      const stepInHg = effectivePfwPrefs.baroUnits === 'HPA' ? 1 / 33.8639 : 0.01;
      const next = Math.max(27.5, Math.min(31.5, Number((bugs.baroInHg + dir * stepInHg).toFixed(2))));
      sendCommand({ type: 'BUG_SET_BARO', baroInHg: next });
    } else if (hit === 'IAS_BUG') {
      sendCommand({ type: 'AFCS_WHEEL_STEP', delta: dir });
    }
  };

  const disp = effectiveState.displays[displayId];
  const showPfw = disp.role === 'PFD1' || disp.role === 'PFD2' || disp.reversionary;
  const showMfw = disp.role === 'MFD1' || disp.splitScreen || disp.reversionary;
  const unitCfg = effectiveState.config.displays.find((d) => d.id === displayId);
  const showEisStrip =
    disp.reversionary || (unitCfg ? unitCfg.eisStripSide !== 'none' : displayId === 'GDU1');

  const formatUtcSec = (ms: number) => {
    const d = new Date(ms);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    const ss = String(d.getUTCSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  };

  return (
    <div class="axis-root">
      <div class="axis-lcd-stage">
        {disp.reversionary && (
          <div class="axis-rev-banner">REVERSIONARY MODE — GDU1 OFFLINE</div>
        )}

        <CnsDataBar
          state={effectiveState}
          displayId={displayId}
          connectionStatus={status}
          latencyMs={latencyMs}
          onCommand={sendCommand}
          world={world}
          auditScreen={auditScreen}
        />

      <main class="axis-main">
        {showEisStrip && <EisStrip state={effectiveState} />}

        {showPfw && (
          <section class="axis-pfw-pane" aria-label="Primary Flight Window" style={{ position: 'relative' }}>
            <canvas
              ref={canvasRef}
              class="axis-pfw-canvas"
              style={{ cursor: pfwHovering ? 'pointer' : 'default' }}
              onClick={handlePfwClick}
              onMouseMove={handlePfwMove}
              onWheel={handlePfwWheel}
              onMouseLeave={() => setPfwHovering(false)}
            />
            {/* Exact 01_full_pfd.png CAS System Alert Window (SAW): [ Close | ALERT | Inhibit ] */}
            {(() => {
              const activeAlert =
                effectiveState.alerts.find((a) => !a.acknowledged && a.severity === 'WARNING') ??
                effectiveState.alerts.find((a) => !a.acknowledged && a.severity === 'CAUTION');
              if (!activeAlert) return null;
              const isWarn = activeAlert.severity === 'WARNING';
              return (
                <div
                  style={{
                    position: 'absolute',
                    left: '50%',
                    bottom: '6px',
                    transform: 'translateX(-50%)',
                    display: 'flex',
                    alignItems: 'stretch',
                    borderRadius: '7px',
                    overflow: 'hidden',
                    boxShadow: '0 4px 16px rgba(0,0,0,0.85)',
                    border: '1px solid #3c424b',
                    zIndex: 15,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => sendCommand({ type: 'ALERT_ACK_ALL' })}
                    style={{
                      background: 'linear-gradient(180deg, #32363d 0%, #1c1e22 100%)',
                      color: '#ffffff',
                      border: 'none',
                      padding: '8px 14px',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Close
                  </button>
                  <div
                    style={{
                      background: isWarn ? '#e52222' : '#ffe600',
                      color: isWarn ? '#ffffff' : '#000000',
                      padding: '8px 22px',
                      fontSize: '15px',
                      fontWeight: 900,
                      letterSpacing: '0.03em',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      minWidth: '140px',
                    }}
                  >
                    {activeAlert.message}
                  </div>
                  <button
                    type="button"
                    onClick={() => sendCommand({ type: 'ALERT_INHIBIT', alertId: activeAlert.id })}
                    style={{
                      background: 'linear-gradient(180deg, #32363d 0%, #1c1e22 100%)',
                      color: '#ffffff',
                      border: 'none',
                      padding: '8px 14px',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Inhibit
                  </button>
                </div>
              );
            })()}
          </section>
        )}

        {showMfw && (
          <MfwPane
            state={effectiveState}
            displayId={displayId}
            world={world}
            svtEnabled={svtEnabled}
            onToggleSvt={() => setSvtEnabled((v) => !v)}
            pfwPrefs={effectivePfwPrefs}
            onUpdatePfwPrefs={updatePfwPrefs}
            audioSettings={audioSettings}
            onUpdateAudioSettings={updateAudioSettings}
            onTestAudioCallout={triggerTestCallout}
            onMapRangeChange={setMapRangeNm}
            onCommand={sendCommand}
            auditScreen={auditScreen}
            mfwMenuOpen={mfwMenuOpen}
            onMfwMenuClose={() => setMfwMenuOpen(false)}
            onOpenDirectTo={() => setDirectToOpen(true)}
            onOpenAudio={() => setAudioOpen(true)}
            onOpenScreenClean={() => setScreenCleanOpen(true)}
            onOpenBrightness={() => setBrightnessModalOpen(true)}
          />
        )}
      </main>

      {/* Authentic Garmin AXIS Bottom DCK Hint & Status Bar (Exact 01_full_pfd.png!) */}
      <div class="axis-status-strip" aria-label="Status and Knob Hints">
        <div class="axis-dck-hint-inline">
          <span>Altitude</span>
          <svg width="18" height="10" viewBox="0 0 18 10">
            <line x1="1" y1="5" x2="5" y2="5" stroke="#c8cdd4" stroke-width="1.2" />
            <circle cx="9" cy="5" r="4" fill="none" stroke="#c8cdd4" stroke-width="1.2" />
            <circle cx="9" cy="5" r="1.5" fill="#c8cdd4" />
            <line x1="13" y1="5" x2="17" y2="5" stroke="#c8cdd4" stroke-width="1.2" />
          </svg>
          <span>Heading</span>
        </div>

        <div class="axis-status-center">
          <button
            type="button"
            style={{
              background: 'transparent',
              border: 'none',
              color: effectiveState.pfwOptions?.timerRunning ? '#00ffff' : '#cfd4dc',
              fontSize: 'inherit',
              fontWeight: effectiveState.pfwOptions?.timerRunning ? 700 : 500,
              cursor: 'pointer',
              padding: 0,
            }}
            onClick={() => sendCommand({ type: 'TIMER_ACTION', action: 'START_STOP' })}
            onDblClick={() => sendCommand({ type: 'TIMER_ACTION', action: 'RESET' })}
            title="Click to Start/Stop Timer · Double-click to Reset"
          >
            Timer{' '}
            {(() => {
              const pfw = effectiveState.pfwOptions;
              if (!pfw || (pfw.timerElapsedSec === 0 && !pfw.timerRunning)) return '--:--:--';
              const dispSec =
                pfw.timerMode === 'DOWN'
                  ? Math.max(0, Math.ceil(pfw.timerTargetSec - pfw.timerElapsedSec))
                  : Math.floor(pfw.timerElapsedSec);
              const hh = String(Math.floor(dispSec / 3600)).padStart(2, '0');
              const mm = String(Math.floor((dispSec % 3600) / 60)).padStart(2, '0');
              const ss = String(dispSec % 60).padStart(2, '0');
              return `${hh}:${mm}:${ss}`;
            })()}
          </button>
          <span>
            {formatUtcSec(effectiveState.serverTimeMs)}
            <span style={{ fontSize: '9px', color: '#9ea5b0' }}>UTC</span>
          </span>
          <span>OAT {Math.round(effectiveState.telemetry.oatC)}°C</span>
          <button
            type="button"
            class="axis-system-chip"
            onClick={() => sendCommand({ type: 'DISPLAY_SET_APP', displayId, app: 'SYSTEM' })}
          >
            System
          </button>
          <button
            type="button"
            class="axis-system-chip"
            style={{ color: audioOpen ? '#00ffff' : '#cfd4dc' }}
            onClick={() => setAudioOpen(true)}
          >
            Audio
          </button>
        </div>

        <div class="axis-dck-hint-inline">
          <span>{showMfw ? 'Selection' : 'None'}</span>
          <svg width="18" height="10" viewBox="0 0 18 10">
            <line x1="1" y1="5" x2="5" y2="5" stroke="#c8cdd4" stroke-width="1.2" />
            <circle cx="9" cy="5" r="4" fill="none" stroke="#c8cdd4" stroke-width="1.2" />
            <circle cx="9" cy="5" r="1.5" fill="#c8cdd4" />
            <line x1="13" y1="5" x2="17" y2="5" stroke="#c8cdd4" stroke-width="1.2" />
          </svg>
          <span>{showMfw ? 'Select App' : 'Baro'}</span>
        </div>
      </div>

      {pfwTouchTarget && (
        <PfwTouchModal
          target={pfwTouchTarget}
          state={effectiveState}
          onClose={() => setPfwTouchTarget(null)}
          onCommand={sendCommand}
          baroUnits={effectivePfwPrefs.baroUnits}
          onToggleBaroUnits={() =>
            updatePfwPrefs({ baroUnits: effectivePfwPrefs.baroUnits === 'HPA' ? 'IN' : 'HPA' })
          }
        />
      )}

      {directToOpen && (
        <DirectToModal
          state={effectiveState}
          world={world}
          onClose={() => setDirectToOpen(false)}
          onCommand={sendCommand}
          onMapRangeChange={setMapRangeNm}
          onOpenWptInfo={() => sendCommand({ type: 'DISPLAY_SET_APP', displayId, app: 'WPT' })}
        />
      )}

      {audioOpen && (
        <AudioPanelModal
          state={effectiveState}
          onClose={() => setAudioOpen(false)}
          onCommand={sendCommand}
          audioSettings={audioSettings}
          onUpdateAudioSettings={updateAudioSettings}
          onTestCallout={triggerTestCallout}
        />
      )}

      {/* Exact 143_settings_brightness.png Garmin AXIS Brightness Modal (Slider % + Manual | Auto + Presets) */}
      {brightnessModalOpen && (
        <div class="axis-right-modal-backdrop top-aligned" onClick={() => setBrightnessModalOpen(false)}>
          <div
            class="axis-trainer-modal"
            style={{ width: '396px', display: 'flex', flexDirection: 'column', gap: '12px', padding: '12px 16px 16px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar" style={{ marginBottom: '2px' }}>
              <button type="button" class="axis-modal-back-btn" onClick={() => setBrightnessModalOpen(false)}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">Brightness</span>
              <span style={{ width: '26px' }} />
            </div>

            <AxisSlider
              label="Brightness"
              value={brightnessPct}
              min={20}
              max={100}
              step={5}
              onChange={(v) => updateBrightness(v)}
            />

            {/* Exact 143_settings_brightness.png Manual | Auto Segmented Bar */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px', background: '#3a404a', borderRadius: '8px', overflow: 'hidden', border: '1px solid #484f58' }}>
              <button
                type="button"
                style={{
                  height: '46px',
                  border: 'none',
                  fontSize: '16px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  color: '#ffffff',
                  background: brightnessPct < 100 ? 'linear-gradient(180deg, #2768d8 0%, #154090 100%)' : '#23262c',
                }}
                onClick={() => updateBrightness(brightnessPct === 100 ? 70 : brightnessPct)}
              >
                Manual
              </button>
              <button
                type="button"
                style={{
                  height: '46px',
                  border: 'none',
                  fontSize: '16px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  color: '#ffffff',
                  background: brightnessPct === 100 ? 'linear-gradient(180deg, #2768d8 0%, #154090 100%)' : '#23262c',
                }}
                onClick={() => updateBrightness(100)}
              >
                Auto
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Exact 145_settings_screen_clean.png Screen Cleaning Mode Overlay w/ 15sec Ring */}
      {screenCleanOpen && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 120,
            background: 'rgba(5, 6, 8, 0.94)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#ffffff',
          }}
        >
          <div
            class="axis-trainer-modal"
            style={{
              width: '380px',
              padding: '22px 24px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '14px',
              textAlign: 'center',
            }}
          >
            <svg width="78" height="78" viewBox="0 0 78 78">
              <circle cx="39" cy="39" r="32" fill="none" stroke="#1e2a38" stroke-width="6" />
              <circle cx="39" cy="39" r="32" fill="none" stroke="#2882e8" stroke-width="6" stroke-dasharray="178 24" transform="rotate(-90 39 39)" />
              <text x="39" y="43" text-anchor="middle" fill="#ffffff" font-size="14" font-weight="600">
                15sec
              </text>
            </svg>
            <div style={{ fontSize: '17px', fontWeight: 500, lineHeight: 1.35 }}>
              Screen cleaning mode active.
              <br />
              <span style={{ fontSize: '14.5px', color: '#cfd4dc' }}>(Press any button to exit)</span>
            </div>
            <button
              type="button"
              class="axis-pill-btn cyan-outline"
              style={{ height: '50px', padding: '0 28px', fontSize: '16px', fontWeight: 500 }}
              onClick={() => setScreenCleanOpen(false)}
            >
              Hold to Exit
            </button>
          </div>
        </div>
      )}

      {/* Non-blocking Display Backlight Dimmer Veil (active when brightness < 100%) */}
      {brightnessPct < 100 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 110,
            background: `rgba(0, 0, 0, ${(((100 - brightnessPct) / 100) * 0.72).toFixed(3)})`,
            pointerEvents: 'none',
          }}
        />
      )}
      </div>

      {showVirtualBezel && (
        <VirtualBezel
          state={effectiveState}
          displayId={displayId}
          onCommand={sendCommand}
          onOpenDirectTo={() => setDirectToOpen(true)}
          onOpenMfwMenu={() => setMfwMenuOpen((v) => !v)}
        />
      )}
    </div>
  );
}
