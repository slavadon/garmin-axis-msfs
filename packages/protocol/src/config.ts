export type GduModel = 'GDU_116NC' | 'GDU_116C' | 'GDU_116B';
export type DisplayRole = 'PFD1' | 'MFD1' | 'PFD2';
export type DisplayId = 'GDU1' | 'GDU2';
export type AirframeId = 'c172_g1000' | 'c182t_g1000';
export type AfcsMode = 'axis_servos' | 'msfs_ap_sync';
export type SystemTopology = 'single_116nc' | 'dual_pfd_mfd' | 'dual_pfd';

export interface DisplayUnitConfig {
  id: DisplayId;
  model: GduModel;
  role: DisplayRole;
  defaultSplit: boolean;
  eisStripSide: 'left' | 'right' | 'none';
}

export interface AxisSystemConfig {
  topology: SystemTopology;
  displays: DisplayUnitConfig[];
  airframeId: AirframeId;
  afcsMode: AfcsMode;
  comSpacingKhz: 25 | 8.33;
  units: {
    distance: 'NM';
    altitude: 'FT';
    speed: 'KT';
    temp: 'C' | 'F';
    baro: 'INHG' | 'HPA';
  };
}

export function createDefaultConfig(
  topology: SystemTopology = 'single_116nc',
  airframeId: AirframeId = 'c172_g1000'
): AxisSystemConfig {
  if (topology === 'dual_pfd_mfd') {
    return {
      topology,
      airframeId,
      afcsMode: 'axis_servos',
      comSpacingKhz: 25,
      units: { distance: 'NM', altitude: 'FT', speed: 'KT', temp: 'C', baro: 'INHG' },
      displays: [
        { id: 'GDU1', model: 'GDU_116NC', role: 'PFD1', defaultSplit: false, eisStripSide: 'none' },
        { id: 'GDU2', model: 'GDU_116NC', role: 'MFD1', defaultSplit: false, eisStripSide: 'left' },
      ],
    };
  }

  return {
    topology: 'single_116nc',
    airframeId,
    afcsMode: 'axis_servos',
    comSpacingKhz: 25,
    units: { distance: 'NM', altitude: 'FT', speed: 'KT', temp: 'C', baro: 'INHG' },
    displays: [
      { id: 'GDU1', model: 'GDU_116NC', role: 'PFD1', defaultSplit: true, eisStripSide: 'left' },
    ],
  };
}
