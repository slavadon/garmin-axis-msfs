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
});
