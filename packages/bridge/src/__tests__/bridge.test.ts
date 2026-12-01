import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { ServerToClientMessage } from '@axis/protocol';
import { AxisBridgeServer } from '../server.js';

function waitForMessage(
  ws: WebSocket,
  predicate: (msg: ServerToClientMessage) => boolean,
  timeoutMs = 3000
): Promise<ServerToClientMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);

    const onMessage = (raw: WebSocket.RawData) => {
      const msg = JSON.parse(raw.toString('utf8')) as ServerToClientMessage;
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off('message', onMessage);
        resolve(msg);
      }
    };
    ws.on('message', onMessage);
  });
}

describe('AxisBridgeServer integration', () => {
  let server: AxisBridgeServer | null = null;

  afterEach(async () => {
    if (server) {
      await server.stop();
      server = null;
    }
  });

  it('streams 50Hz mock telemetry and synchronizes commands across GDU1 & GDU2', async () => {
    server = new AxisBridgeServer({
      port: 0,
      host: '127.0.0.1',
      mock: true,
      airframeId: 'c172_g1000',
      topology: 'dual_pfd_mfd',
    });
    await server.start();

    const port = server.getPort();
    const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    const health = (await healthRes.json()) as { ok: boolean; adapter: string };
    expect(health.ok).toBe(true);
    expect(health.adapter).toBe('mock');

    const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws?display=GDU1`);
    const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws?display=GDU2`);

    const snap1Promise = waitForMessage(ws1, (m) => m.type === 'STATE_SNAPSHOT');
    const snap2Promise = waitForMessage(ws2, (m) => m.type === 'STATE_SNAPSHOT');

    const [snap1, snap2] = await Promise.all([snap1Promise, snap2Promise]);
    expect(snap1.type).toBe('STATE_SNAPSHOT');
    expect(snap2.type).toBe('STATE_SNAPSHOT');

    // Wait for a live 50Hz TELEMETRY_FRAME
    const telemMsg = await waitForMessage(ws1, (m) => m.type === 'TELEMETRY_FRAME');
    expect(telemMsg.type).toBe('TELEMETRY_FRAME');
    if (telemMsg.type === 'TELEMETRY_FRAME') {
      expect(telemMsg.telemetry.simConnected).toBe(true);
      expect(telemMsg.telemetry.iasKt).toBeGreaterThan(80);
    }

    // Send a COM1 swap from GDU1 and verify GDU2 receives updated STATE_SNAPSHOT
    const beforeActive = server.getEngine().getState().telemetry.radios.com1ActiveKhz;
    const beforeStandby = server.getEngine().getState().telemetry.radios.com1StandbyKhz;

    const syncedPromise = waitForMessage(
      ws2,
      (m) =>
        m.type === 'STATE_SNAPSHOT' && m.state.telemetry.radios.com1ActiveKhz === beforeStandby
    );

    ws1.send(JSON.stringify({ type: 'COMMAND', command: { type: 'COM_SWAP', radio: 1 } }));
    const synced = await syncedPromise;
    expect(synced.type).toBe('STATE_SNAPSHOT');
    if (synced.type === 'STATE_SNAPSHOT') {
      expect(synced.state.telemetry.radios.com1ActiveKhz).toBe(beforeStandby);
      expect(synced.state.telemetry.radios.com1StandbyKhz).toBe(beforeActive);
    }

    ws1.close();
    ws2.close();
  });

  it('synchronizes Flight Plan, Procedures, and FMA bidirectionally with WT G1000 NXi plugin', async () => {
    server = new AxisBridgeServer({
      port: 0,
      host: '127.0.0.1',
      mock: true,
      airframeId: 'c172_g1000',
      topology: 'single_116nc',
    });
    await server.start();
    const port = server.getPort();

    const gduWs = new WebSocket(`ws://127.0.0.1:${port}/ws?display=GDU1`);
    await waitForMessage(gduWs, (m) => m.type === 'STATE_SNAPSHOT');

    // Connect simulated WT G1000 NXi MFD plugin (coexisting with wtg1000-nxi-enhancements v823)
    const wtWs = new WebSocket(`ws://127.0.0.1:${port}/ws?role=wtg1000&unit=mfd`);
    await new Promise<void>((res) => wtWs.once('open', () => res()));

    const syncSnapPromise = waitForMessage(
      gduWs,
      (m) => m.type === 'STATE_SNAPSHOT' && m.state.wtSync?.active === true && m.state.wtSync?.enhancementsVer === 823
    );
    wtWs.send(
      JSON.stringify({
        type: 'WT_HELLO',
        unit: 'mfd',
        runtime: 'wtg1000',
        enhancementsVer: 823,
      })
    );
    const syncSnap = await syncSnapPromise;
    expect(syncSnap.type).toBe('STATE_SNAPSHOT');

    // Push a flight plan from G1000 NXi -> verify AXIS receives it as single source of truth
    const fplSnapPromise = waitForMessage(
      gduWs,
      (m) => m.type === 'STATE_SNAPSHOT' && m.state.flightPlan.activeProcedureName === 'KPAE RNAV 16R LPV'
    );
    wtWs.send(
      JSON.stringify({
        type: 'WT_FPL_SNAPSHOT',
        flightPlan: {
          waypoints: [
            {
              uid: 'wt_0_0_KAWO',
              ident: 'KAWO',
              name: 'Arlington Mun',
              kind: 'AIRPORT',
              lat: 48.1607,
              lon: -122.159,
              altitudeConstraintFt: null,
              legRole: 'ENROUTE',
              dtkDeg: null,
              legDistNm: null,
              cumDistNm: 0,
              eteSec: null,
              etaMs: null,
              wtSegIndex: 0,
              wtLegIndex: 0,
            },
            {
              uid: 'wt_2_0_KPAE',
              ident: 'KPAE',
              name: 'Paine Field',
              kind: 'AIRPORT',
              lat: 47.9063,
              lon: -122.2816,
              altitudeConstraintFt: 2000,
              legRole: 'FAF',
              dtkDeg: 196,
              legDistNm: 16.1,
              cumDistNm: 16.1,
              eteSec: 540,
              etaMs: null,
              wtSegIndex: 2,
              wtLegIndex: 0,
            },
          ],
          activeLegIndex: 1,
          isDirectTo: false,
          directToOrigin: null,
          obsActive: false,
          obsCourseDeg: 360,
          suspended: false,
          activeProcedureName: 'KPAE RNAV 16R LPV',
          hold: null,
          nav: {
            activeIdent: 'KPAE',
            fromIdent: 'KAWO',
            dtkDeg: 196,
            brgDeg: 196,
            disNm: 16.1,
            xtkNm: 0,
            cdiDeflection: 0,
            rnpNm: 0.3,
            cdiPhase: 'LPV',
            toFrom: 'TO',
            eteSec: 540,
            etaMs: null,
            nextConstraintIdent: 'KPAE',
            nextConstraintAltFt: 2000,
            todDistNm: 5.2,
            vsrFpm: -500,
            vertDevFt: 0,
            vdiDeflection: 0,
            fpaDeg: -3.0,
          },
        },
      })
    );
    const fplSnap = await fplSnapPromise;
    expect(fplSnap.type).toBe('STATE_SNAPSHOT');
    if (fplSnap.type === 'STATE_SNAPSHOT') {
      expect(fplSnap.state.flightPlan.waypoints.map((w) => w.ident)).toEqual(['KAWO', 'KPAE']);
      expect(fplSnap.state.flightPlan.nav.cdiPhase).toBe('LPV');
    }

    // Send a procedure load command from AXIS -> verify WT G1000 NXi plugin receives WT_EXEC_COMMAND
    const wtCmdPromise = waitForMessage(
      wtWs,
      (m) => m.type === 'WT_EXEC_COMMAND' && m.command.type === 'FPL_LOAD_WT_PROCEDURE'
    );
    gduWs.send(
      JSON.stringify({
        type: 'COMMAND',
        command: {
          type: 'FPL_LOAD_WT_PROCEDURE',
          airportIdent: 'KPAE',
          kind: 'APPROACH',
          procIndex: 0,
          transitionIndex: 0,
          activate: true,
        },
      })
    );
    const wtCmd = await wtCmdPromise;
    expect(wtCmd.type).toBe('WT_EXEC_COMMAND');

    // Query real procedures via HTTP -> WT plugin responds with WT_PROCEDURES_RESULT
    wtWs.once('message', (raw) => {
      const m = JSON.parse(raw.toString('utf8')) as ServerToClientMessage;
      if (m.type === 'WT_QUERY_PROCEDURES') {
        wtWs.send(
          JSON.stringify({
            type: 'WT_PROCEDURES_RESULT',
            requestId: m.requestId,
            catalog: {
              airportIdent: m.airportIdent,
              source: 'wtg1000',
              departures: [],
              arrivals: [],
              approaches: [{ index: 0, name: 'RNAV 16R LPV', transitions: [{ index: -1, name: 'VECTORS (VTF)' }] }],
              visualRunways: [],
            },
          })
        );
      }
    });
    const procRes = await fetch(`http://127.0.0.1:${port}/api/wt/procedures?icao=KPAE`);
    const procJson = (await procRes.json()) as { source: string; approaches: Array<{ name: string }> };
    expect(procJson.source).toBe('wtg1000');
    expect(procJson.approaches[0].name).toBe('RNAV 16R LPV');

    gduWs.close();
    wtWs.close();
  });
});
