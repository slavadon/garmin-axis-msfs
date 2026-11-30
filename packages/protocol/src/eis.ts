export type LeanAssistMode = 'MONITOR' | 'LEAN';

export interface CylinderLeanState {
  cylIndex: number; // 1-based (1..4 or 1..6)
  chtF: number;
  egtF: number;
  peakEgtF: number | null;
  deltaFromPeakF: number | null; // negative = LOP/ROP below peak
  peaked: boolean;
  peakOrder: number | null; // 1 = first to peak, N = last to peak
}

export interface EisFuelComputerState {
  fuelRemainingGal: number;
  fuelUsedGal: number;
  fuelFlowGph: number;
  enduranceSec: number | null;
  rangeNm: number | null;
  galAtDest: number | null;
  reserveGal: number;
  economyNmPerGal: number | null;
}

export interface EisComputerState {
  leanMode: LeanAssistMode;
  cylinders: CylinderLeanState[];
  hottestChtCyl: number; // 1-based
  hottestEgtCyl: number; // 1-based
  chtSpreadF: number;
  egtSpreadF: number;
  firstPeakCyl: number | null;
  lastPeakCyl: number | null;
  carbTempF: number;
  fuel: EisFuelComputerState;
  inhibitedAlertIds: string[];
}

export function createInitialEisState(cylinderCount: 4 | 6 = 4, totalFuelGal = 40): EisComputerState {
  const cylinders: CylinderLeanState[] = Array.from({ length: cylinderCount }, (_, i) => ({
    cylIndex: i + 1,
    chtF: 250,
    egtF: 1100,
    peakEgtF: null,
    deltaFromPeakF: null,
    peaked: false,
    peakOrder: null,
  }));
  return {
    leanMode: 'MONITOR',
    cylinders,
    hottestChtCyl: 1,
    hottestEgtCyl: 1,
    chtSpreadF: 0,
    egtSpreadF: 0,
    firstPeakCyl: null,
    lastPeakCyl: null,
    carbTempF: 65,
    fuel: {
      fuelRemainingGal: totalFuelGal,
      fuelUsedGal: 0,
      fuelFlowGph: 0,
      enduranceSec: null,
      rangeNm: null,
      galAtDest: null,
      reserveGal: 6,
      economyNmPerGal: null,
    },
    inhibitedAlertIds: [],
  };
}
