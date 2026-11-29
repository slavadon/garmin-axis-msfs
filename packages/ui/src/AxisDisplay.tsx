import { useEffect, useRef, useState } from 'preact/hooks';
import {
  type AxisState,
  type DisplayCommand,
  type DisplayId,
  createDefaultConfig,
  createInitialTelemetry,
} from '@axis/protocol';
import { CnsDataBar } from './bars/CnsDataBar.js';
import { VirtualBezel } from './bezel/VirtualBezel.js';
import { EisStrip } from './eis/EisStrip.js';
import { MfwPane } from './mfw/MfwPane.js';
import { renderPfwCanvas } from './pfw/PfwCanvas.js';
import { AxisWsClient, type ConnectionStatus } from './transport/wsClient.js';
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
      fdPitchDeg: 0,
      fdBankDeg: 0,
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
  const [state, setState] = useState<AxisState>(() => createBootState());
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);

  const latestStateRef = useRef<AxisState>(state);
  const wsClientRef = useRef<AxisWsClient | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Keep latest state ref synchronized for the 60fps Canvas 2D loop
  latestStateRef.current = state;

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
          ctx.save();
          ctx.scale(dpr, dpr);
          renderPfwCanvas(ctx, rect.width, rect.height, latestStateRef.current, displayId);
          ctx.restore();
        }
      }

      frames += 1;
      if (now - lastFpsTick >= 1000) {
        const fps = Math.round((frames * 1000) / (now - lastFpsTick));
        frames = 0;
        lastFpsTick = now;
        onStats?.({ fps, latencyMs, status });
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [displayId, latencyMs, status, onStats]);

  const sendCommand = (cmd: DisplayCommand) => {
    wsClientRef.current?.sendCommand(cmd);
  };

  const disp = state.displays[displayId];
  const showPfw = disp.role === 'PFD1' || disp.role === 'PFD2' || disp.reversionary;
  const showMfw = disp.role === 'MFD1' || disp.splitScreen || disp.reversionary;
  const unitCfg = state.config.displays.find((d) => d.id === displayId);
  const showEisStrip =
    disp.reversionary || (unitCfg ? unitCfg.eisStripSide !== 'none' : displayId === 'GDU1');

  return (
    <div class="axis-root">
      {disp.reversionary && (
        <div class="axis-rev-banner">REVERSIONARY MODE — GDU1 OFFLINE</div>
      )}

      <CnsDataBar
        state={state}
        displayId={displayId}
        connectionStatus={status}
        latencyMs={latencyMs}
        onCommand={sendCommand}
      />

      <main class="axis-main">
        {showEisStrip && <EisStrip state={state} />}

        {showPfw && (
          <section class="axis-pfw-pane" aria-label="Primary Flight Window">
            <canvas ref={canvasRef} class="axis-pfw-canvas" />
          </section>
        )}

        {showMfw && <MfwPane state={state} displayId={displayId} onCommand={sendCommand} />}
      </main>

      {showVirtualBezel && (
        <VirtualBezel state={state} displayId={displayId} onCommand={sendCommand} />
      )}
    </div>
  );
}
