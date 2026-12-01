export type TransponderMode = 'OFF' | 'STBY' | 'ON' | 'ALT' | 'GND';

export interface EngineTelemetry {
  rpm: number;
  manifoldPressureInHg: number | null; // null on fixed-pitch C172
  fuelFlowGph: number;
  oilPressPsi: number;
  oilTempF: number;
  chtF: number[]; // length 4 (C172) or 6 (C182T)
  egtF: number[]; // length 4 (C172) or 6 (C182T)
  fuelLeftGal: number;
  fuelRightGal: number;
  busVolts: number;
  alternatorAmps: number;
  batteryAmps: number;
}

export interface RadioTelemetry {
  com1ActiveKhz: number;
  com1StandbyKhz: number;
  com1Tx: boolean;
  com1Rx: boolean;
  com2ActiveKhz: number;
  com2StandbyKhz: number;
  com2Tx: boolean;
  com2Rx: boolean;
  nav1ActiveKhz: number;
  nav1StandbyKhz: number;
  nav1Ident: string;
  nav1ObsDeg: number;
  nav1CdiDeflection: number; // -1..+1
  nav1GsDeflection: number; // -1..+1
  nav1HasLoc: boolean;
  nav1HasGs: boolean;
  nav2ActiveKhz: number;
  nav2StandbyKhz: number;
  nav2Ident: string;
  nav2ObsDeg: number;
  nav2CdiDeflection: number; // -1..+1
  xpdrCode: number;
  xpdrMode: TransponderMode;
  xpdrIdent: boolean;
}

export interface ControlInputsTelemetry {
  aileronInput: number; // -1..+1
  elevatorInput: number; // -1..+1
  elevatorTrimPct: number; // -100..+100
  aileronTrimPct?: number; // -100..+100
  flapsPct?: number; // 0..100
}

/**
 * Live MSFS Autopilot & CDI state read directly via SimConnect at 50 Hz
 * for single-source-of-truth sync with WT G1000 NXi GFC 700.
 */
export interface SimAutopilotTelemetry {
  apMaster: boolean;
  fdActive: boolean;
  ydActive: boolean;
  fdPitchDeg: number;
  fdBankDeg: number;
  hdgLock: boolean;
  navLock: boolean;
  aprLock: boolean;
  altLock: boolean;
  vsLock: boolean;
  flcLock: boolean;
  wingLeveler: boolean;
  backcourse: boolean;
  selectedHdgDeg: number;
  selectedAltFt: number;
  selectedVsFpm: number;
  selectedIasKt: number;
  gpsDrivesNav1: boolean;
}

/**
 * Normalized 50 Hz simulator telemetry frame decoupled from MSFS-specific SimVar names.
 */
export interface SimTelemetry {
  timestampMs: number;
  simConnected: boolean;
  simSource: 'msfs' | 'mock' | 'disconnected';
  aircraftTitle: string;
  // ADAHRS
  pitchDeg: number;
  bankDeg: number;
  headingMagDeg: number;
  headingTrueDeg: number;
  trackTrueDeg: number;
  iasKt: number;
  tasKt: number;
  groundSpeedKt: number;
  indicatedAltFt: number;
  pressureAltFt: number;
  radarAltFt: number;
  verticalSpeedFpm: number;
  slipSkidBall: number; // -1..+1
  turnRateDegPerSec: number;
  gLoad: number;
  aoaNormalized: number; // 0..1
  oatC: number;
  windDirTrueDeg: number;
  windSpeedKt: number;
  baroInHg: number;
  // Position
  latDeg: number;
  lonDeg: number;
  onGround: boolean;
  // Engine & Systems
  engine: EngineTelemetry;
  // Radios & Surveillance
  radios: RadioTelemetry;
  // Pilot flight control inputs (GSA 28 CWS / overpower detection)
  controls: ControlInputsTelemetry;
  // Live MSFS G1000 / SimConnect Autopilot snapshot (present when connected to MSFS)
  simAp?: SimAutopilotTelemetry;
}

export function createInitialTelemetry(airframeId: 'c172_g1000' | 'c182t_g1000' = 'c172_g1000'): SimTelemetry {
  const isSixCyl = airframeId === 'c182t_g1000';
  return {
    timestampMs: Date.now(),
    simConnected: false,
    simSource: 'disconnected',
    aircraftTitle: isSixCyl ? 'Carenado CT182T Skylane G1000' : 'Asobo Cessna 172 Skyhawk G1000',
    pitchDeg: 0,
    bankDeg: 0,
    headingMagDeg: 360,
    headingTrueDeg: 360,
    trackTrueDeg: 360,
    iasKt: 0,
    tasKt: 0,
    groundSpeedKt: 0,
    indicatedAltFt: 800,
    pressureAltFt: 800,
    radarAltFt: 0,
    verticalSpeedFpm: 0,
    slipSkidBall: 0,
    turnRateDegPerSec: 0,
    gLoad: 1.0,
    aoaNormalized: 0.15,
    oatC: 15,
    windDirTrueDeg: 270,
    windSpeedKt: 0,
    baroInHg: 29.92,
    latDeg: 43.9844, // KOSH
    lonDeg: -88.5570,
    onGround: true,
    engine: {
      rpm: 0,
      manifoldPressureInHg: isSixCyl ? 29.9 : null,
      fuelFlowGph: 0,
      oilPressPsi: 0,
      oilTempF: 75,
      chtF: isSixCyl ? [75, 75, 75, 75, 75, 75] : [75, 75, 75, 75],
      egtF: isSixCyl ? [75, 75, 75, 75, 75, 75] : [75, 75, 75, 75],
      fuelLeftGal: isSixCyl ? 43.5 : 26.5,
      fuelRightGal: isSixCyl ? 43.5 : 26.5,
      busVolts: 24.5,
      alternatorAmps: 0,
      batteryAmps: -2.5,
    },
    radios: {
      com1ActiveKhz: 118500,
      com1StandbyKhz: 121900,
      com1Tx: true,
      com1Rx: true,
      com2ActiveKhz: 122800,
      com2StandbyKhz: 125900,
      com2Tx: false,
      com2Rx: true,
      nav1ActiveKhz: 111800,
      nav1StandbyKhz: 109100,
      nav1Ident: 'OSH',
      nav1ObsDeg: 270,
      nav1CdiDeflection: 0,
      nav1GsDeflection: 0,
      nav1HasLoc: false,
      nav1HasGs: false,
      nav2ActiveKhz: 115500,
      nav2StandbyKhz: 110500,
      nav2Ident: 'GRB',
      nav2ObsDeg: 360,
      nav2CdiDeflection: 0,
      xpdrCode: 1200,
      xpdrMode: 'ALT',
      xpdrIdent: false,
    },
    controls: {
      aileronInput: 0,
      elevatorInput: 0,
      elevatorTrimPct: 0,
      aileronTrimPct: 0,
      flapsPct: 0,
    },
  };
}
