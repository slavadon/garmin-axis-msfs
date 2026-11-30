import type { AxisSystemConfig, DisplayId, DisplayRole } from './config.js';
import type { EisComputerState } from './eis.js';
import type { FlightPlanState } from './fpl.js';
import type { SimTelemetry } from './telemetry.js';

export type MfwAppId =
  | 'MAP'
  | 'WPT'
  | 'FPL'
  | 'PROC'
  | 'ENGINE'
  | 'NEAREST'
  | 'CHARTS'
  | 'TRAFFIC'
  | 'WEATHER'
  | 'AFCS'
  | 'EMER'
  | 'SYSTEM';

export type CdiSource = 'GPS' | 'LOC1' | 'VOR1' | 'VOR2';
export type HsiMode = '360' | 'ARC';

export interface DisplayRuntimeState {
  id: DisplayId;
  role: DisplayRole;
  splitScreen: boolean;
  reversionary: boolean;
  activeMfwApp: MfwAppId;
  hsiMode: HsiMode;
  menuOpen: boolean;
  appsDrawerOpen: boolean;
  connectedClients: number;
  leftKnobHint: { outer: string; inner: string; push: string };
  rightKnobHint: { outer: string; inner: string; push: string };
}

export interface BugsState {
  selectedHeadingDeg: number;
  selectedAltitudeFt: number;
  selectedCourseDeg: number;
  selectedIasKt: number;
  selectedVsFpm: number;
  minimumsFt: number | null;
  baroInHg: number;
  baroStd: boolean;
}

export interface AfcsFmaState {
  apEngaged: boolean;
  ydEngaged: boolean;
  fdActive: boolean;
  lateralActive: string; // e.g., 'ROL', 'HDG', 'TRK', 'GPS', 'LOC', 'LVL', 'TO', 'GA'
  lateralArmed: string | null;
  verticalActive: string; // e.g., 'PIT', 'VS', 'IAS', 'ALT', 'ALTS', 'VPTH', 'GP', 'GS', 'LVL', 'TO', 'GA'
  verticalArmed: string | null;
  verticalRefLabel: string | null; // e.g., '↑600FPM', '74KT', '3500FT'
  vnavArmed: boolean;
  apprArmed: boolean;
  espActive: boolean;
  uspActive: boolean;
  fdPitchDeg: number;
  fdBankDeg: number;
}

export interface AirframeLimitsSummary {
  id: string;
  displayName: string;
  cylinders: number;
  hasManifoldPressure: boolean;
  vSpeeds: {
    vs0: number;
    vs1: number;
    vfe: number;
    vno: number;
    vne: number;
    vx: number;
    vy: number;
    vg: number;
    vr: number;
  };
  rpmRedline: number;
  rpmGreenMin: number;
  rpmGreenMax: number;
  mapRedlineInHg: number | null;
  maxFuelPerTankGal: number;
}

export interface AlertItem {
  id: string;
  severity: 'WARNING' | 'CAUTION' | 'ADVISORY';
  message: string;
  acknowledged: boolean;
  timestampMs: number;
}

export interface AxisState {
  seq: number;
  serverTimeMs: number;
  config: AxisSystemConfig;
  airframe: AirframeLimitsSummary;
  telemetry: SimTelemetry;
  bugs: BugsState;
  cdiSource: CdiSource;
  afcs: AfcsFmaState;
  flightPlan: FlightPlanState;
  eis: EisComputerState;
  displays: Record<DisplayId, DisplayRuntimeState>;
  alerts: AlertItem[];
}
