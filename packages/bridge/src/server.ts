import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import {
  type AirframeId,
  type ClientToServerMessage,
  type DisplayId,
  type ServerToClientMessage,
  type SystemTopology,
  createDefaultConfig,
} from '@axis/protocol';
import { AxisEngine } from '@axis/core';
import type { SimAdapter } from './simconnect/simAdapter.js';
import { SyntheticSimAdapter } from './simconnect/syntheticSimAdapter.js';
import { MsfsSimConnectAdapter } from './simconnect/msfsAdapter.js';
import { TerrainService } from './terrain/terrainService.js';
import { NavdataService } from './navdata/navdataService.js';
import { AirspaceFixesService } from './navdata/airspaceFixesService.js';
import { TileProxyService } from './map/tileProxyService.js';
import { TrafficService } from './traffic/trafficService.js';
import { WeatherService } from './weather/weatherService.js';

export interface AxisBridgeServerOptions {
  port?: number;
  host?: string;
  mock?: boolean;
  airframeId?: AirframeId;
  topology?: SystemTopology;
  staticDir?: string;
}

interface ClientMeta {
  ws: WebSocket;
  displayId: DisplayId;
  clientKind: 'msfs_panel' | 'ipad_pwa' | 'desktop_browser';
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

export function getLanAddresses(): string[] {
  const nets = os.networkInterfaces();
  const addrs: string[] = [];
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        addrs.push(net.address);
      }
    }
  }
  return addrs;
}

export class AxisBridgeServer {
  private readonly port: number;
  private readonly host: string;
  private readonly staticDir: string;
  private readonly engine: AxisEngine;
  private readonly adapter: SimAdapter;
  private readonly terrain = new TerrainService();
  private readonly navdata = new NavdataService();
  private readonly airspaceFixes = new AirspaceFixesService();
  private readonly tileProxy = new TileProxyService();
  private readonly weather = new WeatherService();
  private readonly traffic = new TrafficService();
  private readonly clients = new Set<ClientMeta>();
  private httpServer: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private boundPort = 0;

  constructor(opts: AxisBridgeServerOptions = {}) {
    this.port = opts.port ?? 18116;
    this.host = opts.host ?? '0.0.0.0';
    this.staticDir =
      opts.staticDir ?? path.resolve(import.meta.dirname, '../../ipad-pwa/dist');

    const airframeId = opts.airframeId ?? 'c172_g1000';
    const topology = opts.topology ?? 'single_116nc';

    this.adapter = opts.mock
      ? new SyntheticSimAdapter(airframeId)
      : new MsfsSimConnectAdapter(airframeId);

    this.engine = new AxisEngine({
      config: createDefaultConfig(topology, airframeId),
      onSimWrite: (ev) => this.adapter.sendWriteEvent(ev),
    });
  }

  public getPort(): number {
    return this.boundPort || this.port;
  }

  public getEngine(): AxisEngine {
    return this.engine;
  }

  public async start(): Promise<void> {
    this.httpServer = http.createServer((req, res) => this.handleHttp(req, res));
    this.wss = new WebSocketServer({ server: this.httpServer, path: '/ws' });

    this.wss.on('connection', (ws, req) => {
      const reqUrl = new URL(req.url ?? '/ws', `http://${req.headers.host ?? 'localhost'}`);
      const qDisplay = reqUrl.searchParams.get('display') === 'GDU2' ? 'GDU2' : 'GDU1';

      const meta: ClientMeta = {
        ws,
        displayId: qDisplay,
        clientKind: 'desktop_browser',
      };
      this.clients.add(meta);
      this.recountDisplayClients();
      this.sendMessage(ws, { type: 'STATE_SNAPSHOT', state: this.engine.getState() });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString('utf8')) as ClientToServerMessage;
          this.handleClientMessage(meta, msg);
        } catch {
          // Ignore malformed JSON
        }
      });

      ws.on('close', () => {
        this.clients.delete(meta);
        this.recountDisplayClients();
        this.broadcast({ type: 'STATE_SNAPSHOT', state: this.engine.getState() });
      });
    });

    await new Promise<void>((resolve, reject) => {
      this.httpServer!.once('error', reject);
      this.httpServer!.listen(this.port, this.host, () => {
        const addr = this.httpServer!.address();
        this.boundPort = typeof addr === 'object' && addr ? addr.port : this.port;
        resolve();
      });
    });

    // Warm worldwide airports/runways/navaids index asynchronously
    this.navdata.initInBackground();

    this.adapter.start((telemetry) => {
      const needsFullSnapshot = this.engine.ingestTelemetry(telemetry);
      const state = this.engine.getState();
      if (needsFullSnapshot) {
        this.broadcast({ type: 'STATE_SNAPSHOT', state });
      } else {
        this.broadcast({
          type: 'TELEMETRY_FRAME',
          seq: state.seq,
          serverTimeMs: state.serverTimeMs,
          telemetry: state.telemetry,
        });
      }
    });
  }

  public async stop(): Promise<void> {
    this.adapter.stop();
    for (const c of this.clients) {
      c.ws.close();
    }
    this.clients.clear();

    if (this.wss) {
      await new Promise<void>((resolve) => this.wss!.close(() => resolve()));
      this.wss = null;
    }
    if (this.httpServer) {
      await new Promise<void>((resolve) => this.httpServer!.close(() => resolve()));
      this.httpServer = null;
    }
  }

  private handleClientMessage(meta: ClientMeta, msg: ClientToServerMessage): void {
    if (msg.type === 'HELLO') {
      meta.displayId = msg.displayId;
      meta.clientKind = msg.clientKind;
      this.recountDisplayClients();
      this.broadcast({ type: 'STATE_SNAPSHOT', state: this.engine.getState() });
    } else if (msg.type === 'PING') {
      this.sendMessage(meta.ws, {
        type: 'PONG',
        clientTimeMs: msg.clientTimeMs,
        serverTimeMs: Date.now(),
      });
    } else if (msg.type === 'COMMAND') {
      const prevAirframe = this.engine.getState().config.airframeId;
      const nextState = this.engine.applyCommand(msg.command);
      if (nextState.config.airframeId !== prevAirframe) {
        this.adapter.setAirframe(nextState.config.airframeId);
      }
      this.broadcast({ type: 'STATE_SNAPSHOT', state: nextState });
    }
  }

  private recountDisplayClients(): void {
    let gdu1 = 0;
    let gdu2 = 0;
    for (const c of this.clients) {
      if (c.displayId === 'GDU1') gdu1 += 1;
      else if (c.displayId === 'GDU2') gdu2 += 1;
    }
    this.engine.setDisplayClientCount('GDU1', gdu1);
    this.engine.setDisplayClientCount('GDU2', gdu2);
  }

  private broadcast(msg: ServerToClientMessage): void {
    if (this.clients.size === 0) return;
    const encoded = JSON.stringify(msg);
    for (const c of this.clients) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(encoded);
      }
    }
  }

  private sendMessage(ws: WebSocket, msg: ServerToClientMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private handleHttp(req: http.IncomingMessage, res: http.ServerResponse): void {
    const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    // CORS headers so local tools and MSFS panels can query REST endpoints cleanly
    res.setHeader('Access-Control-Allow-Origin', '*');

    if (reqUrl.pathname === '/api/health') {
      const state = this.engine.getState();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          adapter: this.adapter.kind,
          simConnected: state.telemetry.simConnected,
          airframeId: state.config.airframeId,
          topology: state.config.topology,
          clients: this.clients.size,
        })
      );
      return;
    }

    if (reqUrl.pathname === '/api/config') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(this.engine.getState().config));
      return;
    }

    if (reqUrl.pathname === '/api/terrain/grid') {
      const state = this.engine.getState();
      const lat = parseFloat(reqUrl.searchParams.get('lat') ?? String(state.telemetry.latDeg));
      const lon = parseFloat(reqUrl.searchParams.get('lon') ?? String(state.telemetry.lonDeg));
      const radiusNm = parseFloat(reqUrl.searchParams.get('radiusNm') ?? '24');
      const size = parseInt(reqUrl.searchParams.get('size') ?? '48', 10);

      void this.terrain
        .getElevationGrid(lat, lon, radiusNm, size)
        .then((grid) => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(grid));
        })
        .catch(() => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'terrain_error' }));
        });
      return;
    }

    if (reqUrl.pathname === '/api/navdata/search') {
      const state = this.engine.getState();
      const q = reqUrl.searchParams.get('q') ?? '';
      const lat = parseFloat(reqUrl.searchParams.get('lat') ?? String(state.telemetry.latDeg));
      const lon = parseFloat(reqUrl.searchParams.get('lon') ?? String(state.telemetry.lonDeg));
      const results = this.navdata.search(q, lat, lon, 16);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ results }));
      return;
    }

    if (reqUrl.pathname === '/api/navdata/nearby') {
      const state = this.engine.getState();
      const lat = parseFloat(reqUrl.searchParams.get('lat') ?? String(state.telemetry.latDeg));
      const lon = parseFloat(reqUrl.searchParams.get('lon') ?? String(state.telemetry.lonDeg));
      const radiusNm = parseFloat(reqUrl.searchParams.get('radiusNm') ?? '35');
      const maxAirports = parseInt(reqUrl.searchParams.get('maxAirports') ?? '60', 10);
      const maxNavaids = parseInt(reqUrl.searchParams.get('maxNavaids') ?? '40', 10);

      const base = this.navdata.queryNearby(lat, lon, radiusNm, maxAirports, maxNavaids);
      void this.airspaceFixes
        .queryNearby(lat, lon, Math.min(45, radiusNm))
        .then(({ airspaces, fixes, runways: faaRunways }) => {
          // Upgrade US airport runway thresholds with sub-foot survey-grade FAA ADDS coordinates
          const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
          const upgradedAirports =
            faaRunways.length > 0
              ? base.airports.map((apt) => {
                  if (apt.type === 'heliport') return apt;
                  const matched = faaRunways.filter((fr) => {
                    const dNm = Math.hypot((fr.centerLat - apt.lat) * 60, (fr.centerLon - apt.lon) * 60 * cosLat);
                    return dNm < 0.85;
                  });
                  if (matched.length === 0) return apt;
                  return {
                    ...apt,
                    runways: matched.map(({ centerLat: _la, centerLon: _lo, ...rwy }) => rwy),
                  };
                })
              : base.airports;

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ...base, airports: upgradedAirports, airspaces, fixes }));
        })
        .catch(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ...base, airspaces: [], fixes: [] }));
        });
      return;
    }

    if (reqUrl.pathname === '/api/weather') {
      const idsParam = reqUrl.searchParams.get('ids') ?? '';
      const ids = idsParam.split(',').filter(Boolean);
      void this.weather
        .getWeather(ids)
        .then((reports) => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ reports }));
        })
        .catch(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ reports: [] }));
        });
      return;
    }

    if (reqUrl.pathname === '/api/traffic') {
      const state = this.engine.getState();
      const lat = parseFloat(reqUrl.searchParams.get('lat') ?? String(state.telemetry.latDeg));
      const lon = parseFloat(reqUrl.searchParams.get('lon') ?? String(state.telemetry.lonDeg));
      const alt = parseFloat(reqUrl.searchParams.get('alt') ?? String(state.telemetry.indicatedAltFt));
      void this.traffic
        .getNearbyTraffic(lat, lon, alt)
        .then((targets) => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ targets }));
        })
        .catch(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ targets: [] }));
        });
      return;
    }

    const tileMatch = /^\/api\/tiles\/(roads|labels|nexrad)\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(reqUrl.pathname);
    if (tileMatch) {
      const kind = tileMatch[1] as 'roads' | 'labels' | 'nexrad';
      const z = parseInt(tileMatch[2], 10);
      const x = parseInt(tileMatch[3], 10);
      const y = parseInt(tileMatch[4], 10);
      void this.tileProxy
        .getTile(kind, z, x, y)
        .then((buf) => {
          if (!buf) {
            res.writeHead(404);
            res.end();
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'image/png',
            'Cache-Control': 'public, max-age=86400',
          });
          res.end(buf);
        })
        .catch(() => {
          res.writeHead(500);
          res.end();
        });
      return;
    }

    // Serve built @axis/ipad-pwa static assets
    if (!fs.existsSync(this.staticDir)) {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('Garmin AXIS iPad PWA build not found. Run `pnpm build` first.');
      return;
    }

    const rawPath = reqUrl.pathname === '/' ? '/index.html' : reqUrl.pathname;
    const safePath = path.normalize(rawPath).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(this.staticDir, safePath);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(this.staticDir, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  }
}
