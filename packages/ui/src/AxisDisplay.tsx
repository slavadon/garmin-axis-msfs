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
import { VirtualBezel } from './bezel/VirtualBezel.js';
import { EisStrip } from './eis/EisStrip.js';
import { DirectToModal } from './mfw/FplAndWptViews.js';
import { MfwPane } from './mfw/MfwPane.js';
import { AudioPanelModal } from './mfw/WeatherTrafficEmerViews.js';
import { renderPfwCanvas } from './pfw/PfwCanvas.js';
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

export function AxisDisplay({
  displayId,
  wsUrl,
  clientKind = 'desktop_browser',
  showVirtualBezel = true,
  onStats,
}: AxisDisplayProps) {
  const auditScreen = (() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      return sp.get('auditScreen');
    } catch {
      return null;
    }
  })();

  const [state, setState] = useState<AxisState>(() => createBootState());
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [svtEnabled, setSvtEnabled] = useState<boolean>(true);
  const [mapRangeNm, setMapRangeNm] = useState<number>(12);
  const [directToOpen, setDirectToOpen] = useState<boolean>(auditScreen === 'direct_to');
  const [mfwMenuOpen, setMfwMenuOpen] = useState<boolean>(false);
  const [audioOpen, setAudioOpen] = useState<boolean>(false);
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
  const latencyMsRef = useRef<number | null>(latencyMs);
  const statusRef = useRef<ConnectionStatus>(status);
  const onStatsRef = useRef(onStats);
  const worldClientRef = useRef<WorldDataClient | null>(null);
  const wsClientRef = useRef<AxisWsClient | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Keep latest refs synchronized for the 60fps Canvas 2D loop
  latestStateRef.current = state;
  latestWorldRef.current = world;
  svtEnabledRef.current = svtEnabled;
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
        latestStateRef.current = nextState;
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
        latestStateRef.current = merged;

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
              svtEnabledRef.current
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

  const sendCommand = (cmd: DisplayCommand) => {
    if (cmd.type === 'BEZEL_KEY' && cmd.key === 'BACK' && !cmd.longPress) {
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

  const disp = state.displays[displayId];
  const showPfw = disp.role === 'PFD1' || disp.role === 'PFD2' || disp.reversionary;
  const showMfw = disp.role === 'MFD1' || disp.splitScreen || disp.reversionary;
  const unitCfg = state.config.displays.find((d) => d.id === displayId);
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
          state={state}
          displayId={displayId}
          connectionStatus={status}
          latencyMs={latencyMs}
          onCommand={sendCommand}
          world={world}
          auditScreen={auditScreen}
        />

      <main class="axis-main">
        {showEisStrip && <EisStrip state={state} />}

        {showPfw && (
          <section class="axis-pfw-pane" aria-label="Primary Flight Window" style={{ position: 'relative' }}>
            <canvas ref={canvasRef} class="axis-pfw-canvas" />
            {/* Exact 01_full_pfd.png CAS System Alert Window (SAW): [ Close | ALERT | Inhibit ] */}
            {(() => {
              const activeAlert =
                state.alerts.find((a) => !a.acknowledged && a.severity === 'WARNING') ??
                state.alerts.find((a) => !a.acknowledged && a.severity === 'CAUTION');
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
            state={state}
            displayId={displayId}
            world={world}
            svtEnabled={svtEnabled}
            onToggleSvt={() => setSvtEnabled((v) => !v)}
            onMapRangeChange={setMapRangeNm}
            onCommand={sendCommand}
            auditScreen={auditScreen}
            mfwMenuOpen={mfwMenuOpen}
            onMfwMenuClose={() => setMfwMenuOpen(false)}
            onOpenDirectTo={() => setDirectToOpen(true)}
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
              color: state.pfwOptions?.timerRunning ? '#00ffff' : '#cfd4dc',
              fontSize: 'inherit',
              fontWeight: state.pfwOptions?.timerRunning ? 700 : 500,
              cursor: 'pointer',
              padding: 0,
            }}
            onClick={() => sendCommand({ type: 'TIMER_ACTION', action: 'START_STOP' })}
            onDblClick={() => sendCommand({ type: 'TIMER_ACTION', action: 'RESET' })}
            title="Click to Start/Stop Timer · Double-click to Reset"
          >
            Timer{' '}
            {(() => {
              const pfw = state.pfwOptions;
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
            {formatUtcSec(state.serverTimeMs)}
            <span style={{ fontSize: '9px', color: '#9ea5b0' }}>UTC</span>
          </span>
          <span>OAT {Math.round(state.telemetry.oatC)}°C</span>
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
          <span>{showMfw ? 'Selection' : 'Course'}</span>
          <svg width="18" height="10" viewBox="0 0 18 10">
            <line x1="1" y1="5" x2="5" y2="5" stroke="#c8cdd4" stroke-width="1.2" />
            <circle cx="9" cy="5" r="4" fill="none" stroke="#c8cdd4" stroke-width="1.2" />
            <circle cx="9" cy="5" r="1.5" fill="#c8cdd4" />
            <line x1="13" y1="5" x2="17" y2="5" stroke="#c8cdd4" stroke-width="1.2" />
          </svg>
          <span>{showMfw ? 'Select App' : 'Baro'}</span>
        </div>
      </div>

      {directToOpen && (
        <DirectToModal
          state={state}
          world={world}
          onClose={() => setDirectToOpen(false)}
          onCommand={sendCommand}
          onMapRangeChange={setMapRangeNm}
          onOpenWptInfo={() => sendCommand({ type: 'DISPLAY_SET_APP', displayId, app: 'WPT' })}
        />
      )}

      {audioOpen && (
        <AudioPanelModal
          state={state}
          onClose={() => setAudioOpen(false)}
          onCommand={sendCommand}
        />
      )}
      </div>

      {showVirtualBezel && (
        <VirtualBezel
          state={state}
          displayId={displayId}
          onCommand={sendCommand}
          onOpenDirectTo={() => setDirectToOpen(true)}
          onOpenMfwMenu={() => setMfwMenuOpen((v) => !v)}
        />
      )}
    </div>
  );
}
