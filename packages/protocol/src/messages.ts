import type { DisplayCommand } from './commands.js';
import type { DisplayId } from './config.js';
import type { FlightPlanState, WtProcedureCatalog } from './fpl.js';
import type { AxisState, CdiSource } from './state.js';
import type { SimTelemetry } from './telemetry.js';

export interface WtG1000FmaPayload {
  lateralActive: string;
  lateralArmed: string | null;
  verticalActive: string;
  verticalArmed: string | null;
  verticalApproachArmed?: string | null;
  vnavArmed?: boolean;
  apprArmed?: boolean;
  cdiSource?: CdiSource;
  apEngaged?: boolean;
  fdActive?: boolean;
  ydEngaged?: boolean;
  verticalRefLabel?: string | null;
}

/**
 * Messages sent from @axis/bridge to display clients (@axis/ui) or WT G1000 NXi plugin.
 */
export type ServerToClientMessage =
  | { type: 'STATE_SNAPSHOT'; state: AxisState }
  | { type: 'TELEMETRY_FRAME'; seq: number; serverTimeMs: number; telemetry: SimTelemetry }
  | { type: 'PONG'; clientTimeMs: number; serverTimeMs: number }
  | { type: 'WT_EXEC_COMMAND'; command: DisplayCommand }
  | { type: 'WT_QUERY_PROCEDURES'; requestId: string; airportIdent: string };

/**
 * Messages sent from display clients (@axis/ui) or WT G1000 NXi plugin to @axis/bridge.
 */
export type ClientToServerMessage =
  | { type: 'HELLO'; displayId: DisplayId; clientKind: 'msfs_panel' | 'ipad_pwa' | 'desktop_browser' }
  | { type: 'COMMAND'; command: DisplayCommand }
  | { type: 'PING'; clientTimeMs: number }
  | { type: 'WT_HELLO'; unit: 'mfd' | 'pfd'; runtime: 'wtg1000' | 'wtg1000v2'; enhancementsVer: number | null }
  | { type: 'WT_FPL_SNAPSHOT'; flightPlan: FlightPlanState }
  | { type: 'WT_FMA_SNAPSHOT'; fma: WtG1000FmaPayload }
  | { type: 'WT_PROCEDURES_RESULT'; requestId: string; catalog: WtProcedureCatalog };
