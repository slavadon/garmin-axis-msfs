import type {
  AxisState,
  ClientToServerMessage,
  DisplayCommand,
  DisplayId,
  ServerToClientMessage,
  SimTelemetry,
} from '@axis/protocol';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface AxisWsClientOptions {
  wsUrl: string;
  displayId: DisplayId;
  clientKind: 'msfs_panel' | 'ipad_pwa' | 'desktop_browser';
  onStatusChange: (status: ConnectionStatus) => void;
  onStateSnapshot: (state: AxisState) => void;
  onTelemetryFrame: (telemetry: SimTelemetry, seq: number, serverTimeMs: number) => void;
  onLatencyMs?: (rttMs: number) => void;
}

/**
 * Coherent GT-safe singleton WebSocket client.
 * Guarantees at most ONE open socket per display instance, cleanly closed on unmount,
 * with jittered exponential backoff to avoid Coherent GT multi-socket CTD bugs.
 */
export class AxisWsClient {
  private readonly opts: AxisWsClientOptions;
  private ws: WebSocket | null = null;
  private disposed = false;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private retryAttempt = 0;

  constructor(opts: AxisWsClientOptions) {
    this.opts = opts;
  }

  public connect(): void {
    if (this.disposed) return;
    this.clearTimers();
    this.closeSocketOnly();

    this.opts.onStatusChange('connecting');

    let url = this.opts.wsUrl;
    const sep = url.indexOf('?') === -1 ? '?' : '&';
    url = `${url}${sep}display=${encodeURIComponent(this.opts.displayId)}`;

    try {
      const socket = new WebSocket(url);
      this.ws = socket;

      socket.onopen = () => {
        if (this.disposed || this.ws !== socket) {
          socket.close();
          return;
        }
        this.retryAttempt = 0;
        this.opts.onStatusChange('connected');
        this.sendRaw({
          type: 'HELLO',
          displayId: this.opts.displayId,
          clientKind: this.opts.clientKind,
        });
        this.startPingLoop();
      };

      socket.onmessage = (ev) => {
        if (this.disposed || typeof ev.data !== 'string') return;
        try {
          const msg = JSON.parse(ev.data) as ServerToClientMessage;
          if (msg.type === 'STATE_SNAPSHOT') {
            this.opts.onStateSnapshot(msg.state);
          } else if (msg.type === 'TELEMETRY_FRAME') {
            this.opts.onTelemetryFrame(msg.telemetry, msg.seq, msg.serverTimeMs);
          } else if (msg.type === 'PONG' && this.opts.onLatencyMs) {
            this.opts.onLatencyMs(Math.max(0, Date.now() - msg.clientTimeMs));
          }
        } catch {
          // Ignore malformed JSON frames
        }
      };

      socket.onerror = () => {
        // onclose always follows and schedules reconnect
      };

      socket.onclose = () => {
        if (this.ws === socket) {
          this.ws = null;
        }
        this.clearPingTimer();
        this.opts.onStatusChange('disconnected');
        if (!this.disposed) {
          this.scheduleReconnect();
        }
      };
    } catch {
      this.opts.onStatusChange('disconnected');
      this.scheduleReconnect();
    }
  }

  public sendCommand(command: DisplayCommand): void {
    this.sendRaw({ type: 'COMMAND', command });
  }

  public dispose(): void {
    this.disposed = true;
    this.clearTimers();
    this.closeSocketOnly();
  }

  private sendRaw(msg: ClientToServerMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private startPingLoop(): void {
    this.clearPingTimer();
    this.pingTimer = window.setInterval(() => {
      this.sendRaw({ type: 'PING', clientTimeMs: Date.now() });
    }, 3000);
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    const baseMs = Math.min(8000, 500 * Math.pow(2, this.retryAttempt));
    const jitterMs = Math.floor(Math.random() * 250);
    this.retryAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.connect();
    }, baseMs + jitterMs);
  }

  private closeSocketOnly(): void {
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
  }

  private clearPingTimer(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearPingTimer();
    this.clearReconnectTimer();
  }
}
