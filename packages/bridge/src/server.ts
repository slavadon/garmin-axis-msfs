import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import {
  type AirframeId,
  type ClientToServerMessage,
  type DisplayCommand,
  type DisplayId,
  type ServerToClientMessage,
  type SystemTopology,
  type WtProcedureCatalog,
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
import { NavigraphChartsService } from './charts/navigraphChartsService.js';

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
  isWtPlugin?: boolean;
  wtUnit?: 'mfd' | 'pfd';
  wtEnhancementsVer?: number | null;
}

const WT_FORWARD_COMMAND_TYPES = new Set<DisplayCommand['type']>([
  'FPL_DIRECT_TO',
  'FPL_APPEND_WAYPOINT',
  'FPL_INSERT_WAYPOINT',
  'FPL_DELETE_WAYPOINT',
  'FPL_ACTIVATE_LEG',
  'FPL_SET_ALT_CONSTRAINT',
  'FPL_INVERT',
  'FPL_CLEAR',
  'FPL_TOGGLE_OBS',
  'FPL_TOGGLE_SUSP',
  'FPL_LOAD_PROCEDURE',
  'FPL_LOAD_WT_PROCEDURE',
  'FPL_ACTIVATE_VTF',
  'FPL_ACTIVATE_MISSED_APPROACH',
  'FPL_SET_HOLD',
  'FPL_EXIT_HOLD',
  'SMART_GLIDE_ACTIVATE',
  'AFCS_TOGGLE_AP',
  'AFCS_TOGGLE_VNAV',
  'CDI_CYCLE_SOURCE',
]);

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
  private readonly charts = new NavigraphChartsService();
  private readonly clients = new Set<ClientMeta>();
  private readonly wtClients = new Set<ClientMeta>();
  private readonly pendingProcQueries = new Map<
    string,
    { resolve: (catalog: WtProcedureCatalog) => void; timer: NodeJS.Timeout }
  >();
  private procQuerySeq = 1;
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

    const cfg = createDefaultConfig(topology, airframeId);
    // In live MSFS mode, default to syncing directly with the sim's G1000 GFC AP so servos never conflict
    cfg.afcsMode = opts.mock ? 'axis_servos' : 'msfs_ap_sync';

    this.engine = new AxisEngine({
      config: cfg,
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
      const isWt = reqUrl.searchParams.get('role') === 'wtg1000';
      const wtUnit = reqUrl.searchParams.get('unit') === 'pfd' ? 'pfd' : 'mfd';
      const qDisplay = reqUrl.searchParams.get('display') === 'GDU2' ? 'GDU2' : 'GDU1';

      const meta: ClientMeta = {
        ws,
        displayId: qDisplay,
        clientKind: 'desktop_browser',
        isWtPlugin: isWt,
        wtUnit: isWt ? wtUnit : undefined,
      };

      if (isWt) {
        this.wtClients.add(meta);
        this.refreshWtSyncStatus();
      } else {
        this.clients.add(meta);
        this.recountDisplayClients();
        this.sendMessage(ws, { type: 'STATE_SNAPSHOT', state: this.engine.getState() });
      }

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString('utf8')) as ClientToServerMessage;
          this.handleClientMessage(meta, msg);
        } catch {
          // Ignore malformed JSON
        }
      });

      ws.on('close', () => {
        if (meta.isWtPlugin) {
          this.wtClients.delete(meta);
          this.refreshWtSyncStatus();
          this.broadcast({ type: 'STATE_SNAPSHOT', state: this.engine.getState() });
        } else {
          this.clients.delete(meta);
          this.recountDisplayClients();
          this.broadcast({ type: 'STATE_SNAPSHOT', state: this.engine.getState() });
        }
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
    for (const c of this.wtClients) {
      c.ws.close();
    }
    this.wtClients.clear();
    for (const pending of this.pendingProcQueries.values()) {
      clearTimeout(pending.timer);
    }
    this.pendingProcQueries.clear();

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
    if (msg.type === 'WT_HELLO') {
      if (!meta.isWtPlugin) {
        this.clients.delete(meta);
        meta.isWtPlugin = true;
        this.wtClients.add(meta);
        this.recountDisplayClients();
      }
      meta.wtUnit = msg.unit;
      meta.wtEnhancementsVer = msg.enhancementsVer;
      console.log(
        `[WT G1000 NXi] Connected (${msg.runtime}/${msg.unit.toUpperCase()}${msg.enhancementsVer ? `, enhancements v${msg.enhancementsVer}` : ''})`
      );
      this.refreshWtSyncStatus();
      this.broadcast({ type: 'STATE_SNAPSHOT', state: this.engine.getState() });
      return;
    }

    if (msg.type === 'WT_FPL_SNAPSHOT') {
      // Prefer MFD snapshot when both MFD & PFD are connected to avoid duplicate churn
      if (meta.wtUnit === 'pfd' && this.hasWtUnit('mfd')) return;
      const nextState = this.engine.ingestWtFlightPlan(msg.flightPlan);
      this.broadcast({ type: 'STATE_SNAPSHOT', state: nextState });
      return;
    }

    if (msg.type === 'WT_FMA_SNAPSHOT') {
      if (meta.wtUnit === 'pfd' && this.hasWtUnit('mfd')) return;
      const nextState = this.engine.ingestWtFma(msg.fma);
      this.broadcast({ type: 'STATE_SNAPSHOT', state: nextState });
      return;
    }

    if (msg.type === 'WT_PROCEDURES_RESULT') {
      const pending = this.pendingProcQueries.get(msg.requestId);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingProcQueries.delete(msg.requestId);
        pending.resolve(msg.catalog);
      }
      return;
    }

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

      // Forward Flight Plan, Procedure, VNAV & CDI commands to WT G1000 NXi plugin when synced!
      // Only forward AP/VNAV mode toggles when running in msfs_ap_sync mode (never interfere with axis_servos).
      if (nextState.wtSync?.active && WT_FORWARD_COMMAND_TYPES.has(msg.command.type)) {
        const isAfcsCmd = msg.command.type === 'AFCS_TOGGLE_AP' || msg.command.type === 'AFCS_TOGGLE_VNAV';
        if (!isAfcsCmd || nextState.config.afcsMode === 'msfs_ap_sync') {
          this.sendToPrimaryWtPlugin({ type: 'WT_EXEC_COMMAND', command: msg.command });
        }
      }
      this.broadcast({ type: 'STATE_SNAPSHOT', state: nextState });
    }
  }

  private hasWtUnit(unit: 'mfd' | 'pfd'): boolean {
    for (const c of this.wtClients) {
      if (c.wtUnit === unit && c.ws.readyState === WebSocket.OPEN) return true;
    }
    return false;
  }

  private getPrimaryWtClient(): ClientMeta | null {
    let fallback: ClientMeta | null = null;
    for (const c of this.wtClients) {
      if (c.ws.readyState !== WebSocket.OPEN) continue;
      if (c.wtUnit === 'mfd') return c;
      fallback = c;
    }
    return fallback;
  }

  private sendToPrimaryWtPlugin(msg: ServerToClientMessage): boolean {
    const target = this.getPrimaryWtClient();
    if (!target) return false;
    this.sendMessage(target.ws, msg);
    return true;
  }

  private refreshWtSyncStatus(): void {
    const primary = this.getPrimaryWtClient();
    if (primary) {
      this.engine.setWtG1000Status(true, primary.wtUnit ?? 'mfd', primary.wtEnhancementsVer ?? null);
    } else {
      this.engine.setWtG1000Status(false, 'none', null);
    }
  }

  private queryWtProcedures(airportIdent: string): Promise<WtProcedureCatalog> {
    const clean = airportIdent.trim().toUpperCase();
    const empty: WtProcedureCatalog = {
      airportIdent: clean,
      source: 'fallback',
      departures: [],
      arrivals: [],
      approaches: [],
      visualRunways: [],
    };
    if (!this.engine.getState().wtSync?.active || !clean) {
      return Promise.resolve(empty);
    }
    const target = this.getPrimaryWtClient();
    if (!target) return Promise.resolve(empty);

    const requestId = `proc-${Date.now()}-${this.procQuerySeq++}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingProcQueries.delete(requestId);
        resolve(empty);
      }, 2800);
      this.pendingProcQueries.set(requestId, { resolve, timer });
      this.sendMessage(target.ws, {
        type: 'WT_QUERY_PROCEDURES',
        requestId,
        airportIdent: clean,
      });
    });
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

  private readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    return new Promise((resolve) => {
      const chunks: Buffer[] = [];
      let total = 0;
      req.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total <= 65_536) chunks.push(chunk);
      });
      req.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {});
        } catch {
          resolve({});
        }
      });
      req.on('error', () => resolve({}));
    });
  }

  private handleHttp(req: http.IncomingMessage, res: http.ServerResponse): void {
    const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    // CORS headers so local tools and MSFS panels can query REST endpoints cleanly
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (reqUrl.pathname === '/api/health') {
      const state = this.engine.getState();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          adapter: this.adapter.kind,
          simConnected: state.telemetry.simConnected,
          wtG1000Connected: state.wtSync?.connected ?? false,
          wtG1000EnhancementsVer: state.wtSync?.enhancementsVer ?? null,
          airframeId: state.config.airframeId,
          topology: state.config.topology,
          clients: this.clients.size,
        })
      );
      return;
    }

    if (reqUrl.pathname === '/api/wt/procedures') {
      const icao = reqUrl.searchParams.get('icao') ?? '';
      void this.queryWtProcedures(icao).then((catalog) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(catalog));
      });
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

    if (reqUrl.pathname === '/api/charts/status') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(this.charts.getStatus()));
      return;
    }

    if (reqUrl.pathname === '/api/charts/navigraph/config' && req.method === 'POST') {
      void this.readJsonBody(req).then((body) => {
        const clientId = typeof body.clientId === 'string' ? body.clientId : '';
        const clientSecret = typeof body.clientSecret === 'string' ? body.clientSecret : '';
        const status = this.charts.setCredentials(clientId, clientSecret);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(status));
      });
      return;
    }

    if (reqUrl.pathname === '/api/charts/navigraph/auth/start' && req.method === 'POST') {
      void this.charts
        .startDeviceAuth()
        .then((status) => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(status));
        })
        .catch(() => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(this.charts.getStatus()));
        });
      return;
    }

    if (reqUrl.pathname === '/api/charts/navigraph/auth/cancel' && req.method === 'POST') {
      const status = this.charts.cancelDeviceAuth();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(status));
      return;
    }

    if (reqUrl.pathname === '/api/charts/navigraph/auth/signout' && req.method === 'POST') {
      void this.charts.signOut().then((status) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(status));
      });
      return;
    }

    if (reqUrl.pathname === '/api/charts/airport') {
      const icao = reqUrl.searchParams.get('icao') ?? '';
      void this.charts
        .getAirportCharts(icao)
        .then((payload) => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(payload));
        })
        .catch(() => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'charts_index_error', charts: [] }));
        });
      return;
    }

    if (reqUrl.pathname === '/api/charts/image') {
      const icao = reqUrl.searchParams.get('icao') ?? '';
      const chartId = reqUrl.searchParams.get('chartId') ?? '';
      const theme = reqUrl.searchParams.get('theme') === 'night' ? 'night' : 'day';
      void this.charts
        .getChartMedia(icao, chartId, theme)
        .then((media) => {
          if (!media) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'chart_not_found' }));
            return;
          }
          res.writeHead(200, {
            'Content-Type': media.contentType,
            'Cache-Control': 'public, max-age=1800',
          });
          res.end(media.buffer);
        })
        .catch(() => {
          res.writeHead(500);
          res.end();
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
