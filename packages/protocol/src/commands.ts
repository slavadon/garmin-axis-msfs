import type { AirframeId, DisplayId, SystemTopology } from './config.js';
import type { FplWaypointInput } from './fpl.js';
import type { AudioPanelState, CdiSource, HsiMode, MfwAppId, PfwOptionsState } from './state.js';
import type { TransponderMode } from './telemetry.js';

export type KnobSide = 'LEFT' | 'RIGHT';
export type KnobRing = 'OUTER' | 'INNER';

export type DisplayCommand =
  | { type: 'DISPLAY_TOGGLE_SPLIT'; displayId: DisplayId }
  | { type: 'DISPLAY_SET_APP'; displayId: DisplayId; app: MfwAppId }
  | { type: 'DISPLAY_TOGGLE_HSI_MODE'; displayId: DisplayId; mode?: HsiMode }
  | { type: 'BEZEL_KEY'; displayId: DisplayId; key: 'BACK' | 'MENU' | 'EMER' | 'DIRECT_TO'; longPress?: boolean }
  | { type: 'BEZEL_KNOB_TURN'; displayId: DisplayId; side: KnobSide; ring: KnobRing; delta: number }
  | { type: 'BEZEL_KNOB_PUSH'; displayId: DisplayId; side: KnobSide }
  | { type: 'BUG_SET_HDG'; headingDeg: number }
  | { type: 'BUG_SYNC_HDG' }
  | { type: 'BUG_SET_ALT'; altitudeFt: number }
  | { type: 'BUG_SET_CRS'; courseDeg: number }
  | { type: 'BUG_SET_BARO'; baroInHg: number }
  | { type: 'BUG_TOGGLE_STD_BARO' }
  | { type: 'BUG_SET_MINIMUMS'; minimumsFt: number | null }
  | { type: 'PFW_SET_OPTIONS'; patch: Partial<PfwOptionsState> }
  | { type: 'TIMER_ACTION'; action: 'START_STOP' | 'RESET' | 'SET_DOWN'; targetSec?: number }
  | { type: 'CDI_CYCLE_SOURCE'; source?: CdiSource }
  | { type: 'COM_SWAP'; radio: 1 | 2 }
  | { type: 'COM_SET_STANDBY'; radio: 1 | 2; freqKhz: number }
  | { type: 'NAV_SWAP'; radio: 1 | 2 }
  | { type: 'NAV_SET_STANDBY'; radio: 1 | 2; freqKhz: number }
  | { type: 'XPDR_SET_CODE'; code: number }
  | { type: 'XPDR_SET_MODE'; mode: TransponderMode }
  | { type: 'XPDR_IDENT' }
  | { type: 'AFCS_TOGGLE_AP' }
  | { type: 'AFCS_TOGGLE_YD' }
  | { type: 'AFCS_TOGGLE_FD' }
  | { type: 'AFCS_PRESS_LVL' }
  | { type: 'AFCS_PRESS_TOGA' }
  | { type: 'AFCS_TOGGLE_VNAV' }
  | { type: 'AFCS_TOGGLE_APR' }
  | { type: 'AFCS_WHEEL_STEP'; delta: number }
  | { type: 'AFCS_SELECT_LATERAL'; mode: 'ROL' | 'HDG' | 'TRK' | 'GPS' | 'NAV' }
  | { type: 'AFCS_SELECT_VERTICAL'; mode: 'PIT' | 'VS' | 'IAS' | 'ALT' }
  | { type: 'AFCS_SET_MODE'; afcsMode: 'axis_servos' | 'msfs_ap_sync' }
  | { type: 'ALERT_ACK_ALL' }
  | { type: 'ALERT_INHIBIT'; alertId: string }
  | { type: 'EIS_SET_LEAN_MODE'; mode: 'MONITOR' | 'LEAN' }
  | { type: 'EIS_RESET_LEAN' }
  | {
      type: 'EIS_FUEL_SET';
      action: 'FULL' | 'TABS' | 'DELTA' | 'SYNC' | 'RESET_USED';
      deltaGal?: number;
    }
  | { type: 'FPL_DIRECT_TO'; waypoint: FplWaypointInput; inboundCourseDeg?: number }
  | { type: 'FPL_APPEND_WAYPOINT'; waypoint: FplWaypointInput }
  | { type: 'FPL_INSERT_WAYPOINT'; index: number; waypoint: FplWaypointInput }
  | { type: 'FPL_DELETE_WAYPOINT'; uid: string }
  | { type: 'FPL_ACTIVATE_LEG'; index: number }
  | { type: 'FPL_SET_ALT_CONSTRAINT'; uid: string; altitudeFt: number | null }
  | { type: 'FPL_INVERT' }
  | { type: 'FPL_CLEAR' }
  | { type: 'FPL_TOGGLE_OBS' }
  | { type: 'FPL_TOGGLE_SUSP' }
  | { type: 'FPL_LOAD_PROCEDURE'; procedureName: string; waypoints: FplWaypointInput[]; activate?: boolean }
  | {
      type: 'FPL_LOAD_WT_PROCEDURE';
      airportIdent: string;
      kind: 'DEPARTURE' | 'ARRIVAL' | 'APPROACH';
      procIndex: number;
      transitionIndex: number;
      runwayIndex?: number;
      visualRunwayNumber?: number;
      visualRunwayDesignator?: number;
      activate?: boolean;
      vtf?: boolean;
    }
  | { type: 'FPL_ACTIVATE_VTF' }
  | { type: 'FPL_ACTIVATE_MISSED_APPROACH' }
  | { type: 'WT_SET_SYNC_MODE'; mode: 'auto' | 'standalone' }
  | {
      type: 'FPL_SET_HOLD';
      uid: string;
      inboundCourseDeg: number;
      turnDirection: 'R' | 'L';
      legDistNm?: number;
    }
  | { type: 'FPL_EXIT_HOLD' }
  | { type: 'AUDIO_SET'; patch: Partial<AudioPanelState> }
  | {
      type: 'SMART_GLIDE_ACTIVATE';
      airport: {
        ident: string;
        name: string;
        lat: number;
        lon: number;
        elevFt: number;
        ctafMhz: number | null;
        distNm: number;
        brgDeg: number;
        marginFt: number;
      };
    }
  | { type: 'SMART_GLIDE_DEACTIVATE' }
  | { type: 'SYSTEM_SET_CONFIG'; topology?: SystemTopology; airframeId?: AirframeId };
