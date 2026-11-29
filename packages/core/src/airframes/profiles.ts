import type { AirframeId, AirframeLimitsSummary } from '@axis/protocol';

export interface AirframeProfile extends AirframeLimitsSummary {
  id: AirframeId;
  engineModel: string;
  vfeFullFlaps: number;
  vfeInitialFlaps: number;
  maxFuelFlowGph: number;
  oilPressPsi: { minRed: number; minGreen: number; maxGreen: number; maxRed: number };
  oilTempF: { minGreen: number; maxGreen: number; maxRed: number };
  chtRedlineF: number;
  egtMaxF: number;
  glideRatio: number;
  servoGains: {
    rollKp: number;
    rollKi: number;
    rollKd: number;
    pitchKp: number;
    pitchKi: number;
    pitchKd: number;
  };
}

export const AIRFRAME_PROFILES: Record<AirframeId, AirframeProfile> = {
  c172_g1000: {
    id: 'c172_g1000',
    displayName: 'Cessna 172S Skyhawk (G1000)',
    engineModel: 'Lycoming IO-360-L2A',
    cylinders: 4,
    hasManifoldPressure: false,
    vSpeeds: {
      vs0: 40,
      vs1: 48,
      vfe: 85,
      vno: 129,
      vne: 163,
      vx: 62,
      vy: 74,
      vg: 68,
      vr: 55,
    },
    vfeFullFlaps: 85,
    vfeInitialFlaps: 110,
    rpmRedline: 2700,
    rpmGreenMin: 2100,
    rpmGreenMax: 2700,
    mapRedlineInHg: null,
    maxFuelPerTankGal: 26.5,
    maxFuelFlowGph: 15,
    oilPressPsi: { minRed: 20, minGreen: 50, maxGreen: 90, maxRed: 115 },
    oilTempF: { minGreen: 100, maxGreen: 245, maxRed: 245 },
    chtRedlineF: 500,
    egtMaxF: 1650,
    glideRatio: 9.0,
    servoGains: {
      rollKp: 0.045,
      rollKi: 0.008,
      rollKd: 0.015,
      pitchKp: 0.055,
      pitchKi: 0.012,
      pitchKd: 0.018,
    },
  },
  c182t_g1000: {
    id: 'c182t_g1000',
    displayName: 'Cessna CT182T Skylane (G1000)',
    engineModel: 'Lycoming IO-540-AB1A5',
    cylinders: 6,
    hasManifoldPressure: true,
    vSpeeds: {
      vs0: 49,
      vs1: 54,
      vfe: 100,
      vno: 140,
      vne: 175,
      vx: 65,
      vy: 80,
      vg: 76,
      vr: 55,
    },
    vfeFullFlaps: 100,
    vfeInitialFlaps: 140,
    rpmRedline: 2400,
    rpmGreenMin: 2000,
    rpmGreenMax: 2400,
    mapRedlineInHg: 29.5,
    maxFuelPerTankGal: 43.5,
    maxFuelFlowGph: 20,
    oilPressPsi: { minRed: 25, minGreen: 55, maxGreen: 95, maxRed: 115 },
    oilTempF: { minGreen: 100, maxGreen: 245, maxRed: 245 },
    chtRedlineF: 500,
    egtMaxF: 1650,
    glideRatio: 9.2,
    servoGains: {
      rollKp: 0.04,
      rollKi: 0.007,
      rollKd: 0.016,
      pitchKp: 0.05,
      pitchKi: 0.014,
      pitchKd: 0.02,
    },
  },
};

export function toAirframeSummary(profile: AirframeProfile): AirframeLimitsSummary {
  return {
    id: profile.id,
    displayName: profile.displayName,
    cylinders: profile.cylinders,
    hasManifoldPressure: profile.hasManifoldPressure,
    vSpeeds: { ...profile.vSpeeds },
    rpmRedline: profile.rpmRedline,
    rpmGreenMin: profile.rpmGreenMin,
    rpmGreenMax: profile.rpmGreenMax,
    mapRedlineInHg: profile.mapRedlineInHg,
    maxFuelPerTankGal: profile.maxFuelPerTankGal,
  };
}
