import type { DisplayCommand } from './commands.js';
import type { DisplayId } from './config.js';
import type { AxisState } from './state.js';
import type { SimTelemetry } from './telemetry.js';

/**
 * Messages sent from @axis/bridge to display clients (@axis/ui).
 */
export type ServerToClientMessage =
  | { type: 'STATE_SNAPSHOT'; state: AxisState }
  | { type: 'TELEMETRY_FRAME'; seq: number; serverTimeMs: number; telemetry: SimTelemetry }
  | { type: 'PONG'; clientTimeMs: number; serverTimeMs: number };

/**
 * Messages sent from display clients (@axis/ui) to @axis/bridge.
 */
export type ClientToServerMessage =
  | { type: 'HELLO'; displayId: DisplayId; clientKind: 'msfs_panel' | 'ipad_pwa' | 'desktop_browser' }
  | { type: 'COMMAND'; command: DisplayCommand }
  | { type: 'PING'; clientTimeMs: number };
