import {
  open,
  EventFlag,
  Protocol,
  RawBuffer,
  SimConnectDataType,
  SimConnectPeriod,
  SimConnectConstants,
  type SimConnectConnection,
} from 'node-simconnect';
import {
  type AirframeId,
  type SimTelemetry,
  type TransponderMode,
  createInitialTelemetry,
} from '@axis/protocol';
import type { SimWriteEvent } from '@axis/core';
import type { SimAdapter } from './simAdapter.js';

const DATA_DEF_TELEMETRY = 1;
const DATA_DEF_XPDR_STATE = 2;
const DATA_DEF_ALT_BUG = 3;
const DATA_REQ_TELEMETRY = 1;

const EVT_COM1_SWAP = 101;
const EVT_COM2_SWAP = 102;
const EVT_NAV1_SWAP = 103;
const EVT_NAV2_SWAP = 104;
const EVT_COM1_STBY_HZ = 105;
const EVT_COM2_STBY_HZ = 106;
const EVT_NAV1_STBY_HZ = 107;
const EVT_NAV2_STBY_HZ = 108;
const EVT_XPDR_SET = 109;
const EVT_XPDR_IDENT = 110;
const EVT_KOHLSMAN_SET = 111;
const EVT_HDG_BUG_SET = 112;
const EVT_ALT_BUG_SET = 113;
const EVT_AP_ON = 114;
const EVT_AP_OFF = 115;
const EVT_AILERON_SET = 116;
const EVT_ELEVATOR_SET = 117;
const EVT_AP_FD_TOGGLE = 118;
const EVT_AP_YD_TOGGLE = 119;
const EVT_AP_HDG_HOLD = 120;
const EVT_AP_NAV_HOLD = 121;
const EVT_AP_APR_HOLD = 122;
const EVT_AP_ALT_HOLD = 123;
const EVT_AP_VS_HOLD = 124;
const EVT_AP_FLC_HOLD = 125;
const EVT_AP_WING_LEVELER = 126;
const EVT_AP_TOGA = 127;
const EVT_AP_VS_SET = 128;
const EVT_AP_IAS_SET = 129;
const EVT_AP_PITCH_UP = 130;
const EVT_AP_PITCH_DN = 131;
const EVT_VOR1_SET = 132;
const EVT_VOR2_SET = 133;
const EVT_TOGGLE_GPS_DRIVES_NAV1 = 134;

function mapXpdrState(state: number): TransponderMode {
  switch (Math.round(state)) {
    case 0:
      return 'OFF';
    case 1:
      return 'STBY';
    case 2:
      return 'ON';
    case 3:
      return 'ON';
    case 4:
      return 'ALT';
    case 5:
      return 'GND';
    default:
      return 'ALT';
  }
}

function toMsfsXpdrEnum(mode: TransponderMode): number {
  switch (mode) {
    case 'OFF':
      return 0;
    case 'STBY':
      return 1;
    case 'ON':
      return 3;
    case 'ALT':
      return 4;
    case 'GND':
      return 5;
  }
}

function encodeBcd16(decimalFourDigits: number): number {
  const s = String(Math.max(0, Math.min(7777, Math.round(decimalFourDigits)))).padStart(4, '0');
  return (
    (parseInt(s[0], 10) << 12) |
    (parseInt(s[1], 10) << 8) |
    (parseInt(s[2], 10) << 4) |
    parseInt(s[3], 10)
  );
}

/**
 * Live MSFS 2020 & MSFS 2024 SimConnect adapter powered by `node-simconnect`.
 * Automatically retries connection every 3s while MSFS is starting or closed.
 */
export class MsfsSimConnectAdapter implements SimAdapter {
  public readonly kind = 'msfs' as const;
  private airframeId: AirframeId;
  private handle: SimConnectConnection | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private stopped = true;
  private onTelemetry: ((telemetry: SimTelemetry) => void) | null = null;
  private lastTelemetry: SimTelemetry;

  constructor(airframeId: AirframeId = 'c172_g1000') {
    this.airframeId = airframeId;
    this.lastTelemetry = createInitialTelemetry(airframeId);
  }

  public start(onTelemetry: (telemetry: SimTelemetry) => void): void {
    this.stopped = false;
    this.onTelemetry = onTelemetry;
    void this.connectOnce();
  }

  public stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.handle) {
      try {
        this.handle.close();
      } catch {
        // Ignore close errors
      }
      this.handle = null;
    }
  }

  public setAirframe(airframeId: AirframeId): void {
    this.airframeId = airframeId;
  }

  public sendWriteEvent(event: SimWriteEvent): void {
    if (!this.handle) return;
    const objId = SimConnectConstants.OBJECT_ID_USER;
    const prio = 1; // SimConnect NotificationPriority.HIGHEST
    const flags = EventFlag.EVENT_FLAG_GROUPID_IS_PRIORITY;
    const tx = (evtId: number, data = 0) => {
      this.handle?.transmitClientEvent(objId, evtId, data, prio, flags);
    };

    try {
      switch (event.type) {
        case 'COM_SWAP':
          tx(event.radio === 1 ? EVT_COM1_SWAP : EVT_COM2_SWAP, 0);
          break;
        case 'COM_SET_STANDBY':
          tx(event.radio === 1 ? EVT_COM1_STBY_HZ : EVT_COM2_STBY_HZ, event.freqKhz * 1000);
          break;
        case 'NAV_SWAP':
          tx(event.radio === 1 ? EVT_NAV1_SWAP : EVT_NAV2_SWAP, 0);
          break;
        case 'NAV_SET_STANDBY':
          tx(event.radio === 1 ? EVT_NAV1_STBY_HZ : EVT_NAV2_STBY_HZ, event.freqKhz * 1000);
          break;
        case 'XPDR_SET_CODE':
          tx(EVT_XPDR_SET, encodeBcd16(event.code));
          break;
        case 'XPDR_SET_MODE': {
          const rb = new RawBuffer(8);
          rb.writeFloat64(toMsfsXpdrEnum(event.mode));
          this.handle.setDataOnSimObject(DATA_DEF_XPDR_STATE, objId, {
            buffer: rb,
            arrayCount: 1,
            tagged: false,
          });
          break;
        }
        case 'XPDR_IDENT':
          tx(EVT_XPDR_IDENT, 1);
          break;
        case 'BARO_SET_INHG': {
          // KOHLSMAN_SET expects millibars * 16
          const mb16 = Math.round(event.baroInHg * 33.8638866667 * 16);
          tx(EVT_KOHLSMAN_SET, mb16);
          break;
        }
        case 'HDG_BUG_SET':
          tx(EVT_HDG_BUG_SET, Math.round(event.headingDeg));
          break;
        case 'ALT_BUG_SET': {
          // Write AUTOPILOT ALTITUDE LOCK VAR:1 directly so WT G1000 NXi accepts arbitrary jumps
          // (AP_ALT_VAR_SET_ENGLISH is clamped to ±1000 ft/frame by WT G1000's APAltManager).
          const target = Math.max(0, Math.min(50000, Math.round(event.altitudeFt)));
          const rb = new RawBuffer(8);
          rb.writeFloat64(target);
          this.handle.setDataOnSimObject(DATA_DEF_ALT_BUG, objId, {
            buffer: rb,
            arrayCount: 1,
            tagged: false,
          });
          break;
        }
        case 'VS_BUG_SET': {
          // SimConnect uint32 payload for signed integer VS in FPM
          const rawVs = Math.round(event.vsFpm) >>> 0;
          tx(EVT_AP_VS_SET, rawVs);
          break;
        }
        case 'IAS_BUG_SET':
          tx(EVT_AP_IAS_SET, Math.max(40, Math.round(event.iasKt)));
          break;
        case 'CRS_BUG_SET':
          tx(event.radio === 2 ? EVT_VOR2_SET : EVT_VOR1_SET, Math.round(event.courseDeg) % 360);
          break;
        case 'CDI_GPS_SET': {
          const curGps = this.lastTelemetry.simAp?.gpsDrivesNav1 ?? true;
          if (curGps !== event.gpsActive) {
            tx(EVT_TOGGLE_GPS_DRIVES_NAV1, 0);
          }
          break;
        }
        case 'AP_MASTER_SET': {
          // WT G1000 NXi / GFC 700 intercepts AP_MASTER (toggle) rather than AUTOPILOT_ON.
          const curAp = this.lastTelemetry.simAp?.apMaster ?? false;
          if (curAp !== event.engaged) {
            tx(EVT_AP_ON, 0);
          }
          if (!event.engaged) {
            tx(EVT_AP_OFF, 0);
          }
          break;
        }
        case 'AP_FD_TOGGLE':
          tx(EVT_AP_FD_TOGGLE, 0);
          break;
        case 'AP_YD_TOGGLE':
          tx(EVT_AP_YD_TOGGLE, 0);
          break;
        case 'AP_HDG_HOLD':
          tx(EVT_AP_HDG_HOLD, 0);
          break;
        case 'AP_NAV_HOLD':
          tx(EVT_AP_NAV_HOLD, 0);
          break;
        case 'AP_APR_HOLD':
          tx(EVT_AP_APR_HOLD, 0);
          break;
        case 'AP_ALT_HOLD':
          tx(EVT_AP_ALT_HOLD, 0);
          break;
        case 'AP_VS_HOLD':
          tx(EVT_AP_VS_HOLD, 0);
          break;
        case 'AP_FLC_HOLD':
          tx(EVT_AP_FLC_HOLD, 0);
          break;
        case 'AP_WING_LEVELER':
          tx(EVT_AP_WING_LEVELER, 0);
          break;
        case 'AP_TOGA':
          tx(EVT_AP_TOGA, 0);
          break;
        case 'AP_PITCH_STEP':
          tx(event.delta >= 0 ? EVT_AP_PITCH_UP : EVT_AP_PITCH_DN, 0);
          break;
        case 'SERVO_SET': {
          // MSFS AILERON_SET (+ = left roll) and ELEVATOR_SET (+ = nose down) are inverted vs
          // Gsa28ServoLoop (+aileronCmd = right roll, +elevatorCmd = nose up).
          // SimConnect transmitClientEvent expects uint32 two's complement for negative values.
          const ail = Math.max(-16383, Math.min(16383, Math.round(-event.aileronCmd * 16383))) >>> 0;
          const elv = Math.max(-16383, Math.min(16383, Math.round(-event.elevatorCmd * 16383))) >>> 0;
          tx(EVT_AILERON_SET, ail);
          tx(EVT_ELEVATOR_SET, elv);
          break;
        }
        default:
          break;
      }
    } catch {
      // Ignore transient transmit errors
    }
  }

  private async connectOnce(): Promise<void> {
    if (this.stopped) return;
    try {
      const { handle } = await open('Garmin AXIS Bridge', Protocol.KittyHawk);
      if (this.stopped) {
        handle.close();
        return;
      }
      this.handle = handle;
      console.log('[SimConnect] Connected to MSFS 2020/2024');
      this.setupDefinitions(handle);

      handle.on('exception', (ex) => {
        console.warn(`[SimConnect Exception] id=${ex.exception} sendId=${ex.sendId} idx=${ex.index}`);
      });

      handle.on('close', () => {
        console.log('[SimConnect] Disconnected from MSFS — retrying...');
        this.handle = null;
        this.emitDisconnected();
        this.scheduleReconnect();
      });

      handle.on('quit', () => {
        console.log('[SimConnect] Simulator closed — waiting for MSFS...');
        this.handle = null;
        this.emitDisconnected();
        this.scheduleReconnect();
      });

      handle.on('simObjectData', (recv) => {
        if (recv.requestID !== DATA_REQ_TELEMETRY) return;
        const d = recv.data;
        const is182 = this.airframeId === 'c182t_g1000';
        const cylCount = is182 ? 6 : 4;

        const pitchDeg = -d.readFloat64(); // MSFS pitch is negative nose-up
        const bankDeg = -d.readFloat64(); // MSFS bank is negative right-wing-down
        const headingMagDeg = d.readFloat64();
        const headingTrueDeg = d.readFloat64();
        const trackTrueDeg = d.readFloat64();
        const iasKt = d.readFloat64();
        const tasKt = d.readFloat64();
        const groundSpeedKt = d.readFloat64();
        const indicatedAltFt = d.readFloat64();
        const pressureAltFt = d.readFloat64();
        const radarAltFt = d.readFloat64();
        const verticalSpeedFpm = d.readFloat64();
        const slipSkidBall = d.readFloat64();
        const turnRateDegPerSec = d.readFloat64();
        const gLoad = d.readFloat64();
        const aoaNormalized = d.readFloat64();
        const oatC = d.readFloat64();
        const windDirTrueDeg = d.readFloat64();
        const windSpeedKt = d.readFloat64();
        const baroInHg = d.readFloat64();
        const latDeg = d.readFloat64();
        const lonDeg = d.readFloat64();
        const onGround = d.readFloat64() > 0.5;

        const rpm = d.readFloat64();
        const manifoldPressure = d.readFloat64();
        const fuelFlowGph = d.readFloat64();
        const oilPressPsi = d.readFloat64();
        const oilTempF = d.readFloat64();
        const baseChtF = d.readFloat64();
        const baseEgtF = d.readFloat64();
        const fuelLeftGal = d.readFloat64();
        const fuelRightGal = d.readFloat64();
        const busVolts = d.readFloat64();
        const alternatorAmps = d.readFloat64();
        const batteryAmps = d.readFloat64();

        const com1ActiveKhz = Math.round(d.readFloat64());
        const com1StandbyKhz = Math.round(d.readFloat64());
        const com2ActiveKhz = Math.round(d.readFloat64());
        const com2StandbyKhz = Math.round(d.readFloat64());
        const nav1ActiveKhz = Math.round(d.readFloat64());
        const nav1StandbyKhz = Math.round(d.readFloat64());
        const nav1ObsDeg = d.readFloat64();
        const nav1CdiDeflection = d.readFloat64() / 127;
        // MSFS NAV GSI:1 is negative (-119) when glideslope is ABOVE aircraft; negate so +1 = diamond UP (matches PfwCanvas!)
        const nav1GsDeflection = -d.readFloat64() / 119;
        const nav1HasLoc = d.readFloat64() > 0.5;
        const nav1HasGs = d.readFloat64() > 0.5;
        const nav2ActiveKhz = Math.round(d.readFloat64());
        const nav2StandbyKhz = Math.round(d.readFloat64());
        const nav2ObsDeg = d.readFloat64();
        const nav2CdiDeflection = d.readFloat64() / 127;
        const xpdrCode = Math.round(d.readFloat64());
        const xpdrMode = mapXpdrState(d.readFloat64());
        const xpdrIdent = d.readFloat64() > 0.5;

        const aileronInput = d.readFloat64();
        const elevatorInput = d.readFloat64();
        const elevatorTrimPct = d.readFloat64();
        const aileronTrimPct = d.readFloat64();
        const flapsPct = d.readFloat64();

        // Live MSFS Autopilot & CDI SimVars (single source of truth for WT G1000 NXi GFC 700!)
        const apMaster = d.readFloat64() > 0.5;
        const fdActive = d.readFloat64() > 0.5;
        const ydActive = d.readFloat64() > 0.5;
        const fdPitchDeg = -d.readFloat64(); // MSFS pitch is negative nose-up
        const fdBankDeg = d.readFloat64(); // MSFS AUTOPILOT FLIGHT DIRECTOR BANK is positive right-wing-down!
        const hdgLock = d.readFloat64() > 0.5;
        const navLock = d.readFloat64() > 0.5;
        const aprLock = d.readFloat64() > 0.5;
        const altLock = d.readFloat64() > 0.5;
        const vsLock = d.readFloat64() > 0.5;
        const flcLock = d.readFloat64() > 0.5;
        const wingLeveler = d.readFloat64() > 0.5;
        const backcourse = d.readFloat64() > 0.5;
        const selectedHdgDeg = d.readFloat64();
        const selectedAltFt = d.readFloat64();
        const selectedVsFpm = d.readFloat64();
        const selectedIasKt = d.readFloat64();
        const gpsDrivesNav1 = d.readFloat64() > 0.5;

        // Synthesize realistic slight cylinder-to-cylinder dispersion from MSFS primary CHT/EGT
        const chtOffsets = [-8, 6, 2, -4, 9, -2];
        const egtOffsets = [-18, 12, 4, 22, 8, -10];
        const chtF = Array.from({ length: cylCount }, (_, i) => baseChtF + chtOffsets[i]);
        const egtF = Array.from({ length: cylCount }, (_, i) => baseEgtF + egtOffsets[i]);

        this.lastTelemetry = {
          timestampMs: Date.now(),
          simConnected: true,
          simSource: 'msfs',
          aircraftTitle: is182 ? 'Carenado CT182T Skylane G1000' : 'Asobo Cessna 172 Skyhawk G1000',
          pitchDeg,
          bankDeg,
          headingMagDeg,
          headingTrueDeg,
          trackTrueDeg,
          iasKt,
          tasKt,
          groundSpeedKt,
          indicatedAltFt,
          pressureAltFt,
          radarAltFt,
          verticalSpeedFpm,
          slipSkidBall,
          turnRateDegPerSec,
          gLoad,
          aoaNormalized,
          oatC,
          windDirTrueDeg,
          windSpeedKt,
          baroInHg,
          latDeg,
          lonDeg,
          onGround,
          engine: {
            rpm,
            manifoldPressureInHg: is182 ? manifoldPressure : null,
            fuelFlowGph,
            oilPressPsi,
            oilTempF,
            chtF,
            egtF,
            fuelLeftGal,
            fuelRightGal,
            busVolts,
            alternatorAmps,
            batteryAmps,
          },
          radios: {
            com1ActiveKhz,
            com1StandbyKhz,
            com1Tx: true,
            com1Rx: true,
            com2ActiveKhz,
            com2StandbyKhz,
            com2Tx: false,
            com2Rx: true,
            nav1ActiveKhz,
            nav1StandbyKhz,
            nav1Ident: '',
            nav1ObsDeg,
            nav1CdiDeflection,
            nav1GsDeflection,
            nav1HasLoc,
            nav1HasGs,
            nav2ActiveKhz,
            nav2StandbyKhz,
            nav2Ident: '',
            nav2ObsDeg,
            nav2CdiDeflection,
            xpdrCode,
            xpdrMode,
            xpdrIdent,
          },
          controls: {
            aileronInput,
            elevatorInput,
            elevatorTrimPct,
            aileronTrimPct,
            flapsPct,
          },
          simAp: {
            apMaster,
            fdActive,
            ydActive,
            fdPitchDeg,
            fdBankDeg,
            hdgLock,
            navLock,
            aprLock,
            altLock,
            vsLock,
            flcLock,
            wingLeveler,
            backcourse,
            selectedHdgDeg,
            selectedAltFt,
            selectedVsFpm,
            selectedIasKt,
            gpsDrivesNav1,
          },
        };

        this.onTelemetry?.(this.lastTelemetry);
      });
    } catch {
      this.emitDisconnected();
      this.scheduleReconnect();
    }
  }

  private setupDefinitions(handle: SimConnectConnection): void {
    const vars: Array<[string, string]> = [
      ['PLANE PITCH DEGREES', 'degrees'],
      ['PLANE BANK DEGREES', 'degrees'],
      ['PLANE HEADING DEGREES MAGNETIC', 'degrees'],
      ['PLANE HEADING DEGREES TRUE', 'degrees'],
      ['GPS GROUND TRUE TRACK', 'degrees'],
      ['AIRSPEED INDICATED', 'knots'],
      ['AIRSPEED TRUE', 'knots'],
      ['GROUND VELOCITY', 'knots'],
      ['INDICATED ALTITUDE', 'feet'],
      ['PRESSURE ALTITUDE', 'feet'],
      ['RADIO HEIGHT', 'feet'],
      ['VERTICAL SPEED', 'feet per minute'],
      ['TURN COORDINATOR BALL', 'position'],
      ['DELTA HEADING RATE', 'degrees per second'],
      ['G FORCE', 'gforce'],
      ['INCIDENCE ALPHA', 'radians'],
      ['AMBIENT TEMPERATURE', 'celsius'],
      ['AMBIENT WIND DIRECTION', 'degrees'],
      ['AMBIENT WIND VELOCITY', 'knots'],
      ['KOHLSMAN SETTING HG', 'inHg'],
      ['PLANE LATITUDE', 'degrees'],
      ['PLANE LONGITUDE', 'degrees'],
      ['SIM ON GROUND', 'bool'],
      ['GENERAL ENG RPM:1', 'rpm'],
      ['ENG MANIFOLD PRESSURE:1', 'inHg'],
      ['ENG FUEL FLOW GPH:1', 'gallons per hour'],
      ['GENERAL ENG OIL PRESSURE:1', 'psi'],
      ['GENERAL ENG OIL TEMPERATURE:1', 'fahrenheit'],
      ['ENG CYLINDER HEAD TEMPERATURE:1', 'fahrenheit'],
      ['ENG EXHAUST GAS TEMPERATURE:1', 'fahrenheit'],
      ['FUEL TANK LEFT MAIN QUANTITY', 'gallons'],
      ['FUEL TANK RIGHT MAIN QUANTITY', 'gallons'],
      ['ELECTRICAL MAIN BUS VOLTAGE', 'volts'],
      ['ELECTRICAL GENALT BUS AMPS:1', 'amperes'],
      ['ELECTRICAL BATTERY LOAD', 'amperes'],
      ['COM ACTIVE FREQUENCY:1', 'kilohertz'],
      ['COM STANDBY FREQUENCY:1', 'kilohertz'],
      ['COM ACTIVE FREQUENCY:2', 'kilohertz'],
      ['COM STANDBY FREQUENCY:2', 'kilohertz'],
      ['NAV ACTIVE FREQUENCY:1', 'kilohertz'],
      ['NAV STANDBY FREQUENCY:1', 'kilohertz'],
      ['NAV OBS:1', 'degrees'],
      ['NAV CDI:1', 'number'],
      ['NAV GSI:1', 'number'],
      ['NAV HAS LOCALIZER:1', 'bool'],
      ['NAV HAS GLIDE SLOPE:1', 'bool'],
      ['NAV ACTIVE FREQUENCY:2', 'kilohertz'],
      ['NAV STANDBY FREQUENCY:2', 'kilohertz'],
      ['NAV OBS:2', 'degrees'],
      ['NAV CDI:2', 'number'],
      ['TRANSPONDER CODE:1', 'number'],
      ['TRANSPONDER STATE:1', 'enum'],
      ['TRANSPONDER IDENT:1', 'bool'],
      ['YOKE X POSITION', 'position'],
      ['YOKE Y POSITION', 'position'],
      ['ELEVATOR TRIM PCT', 'percent'],
      ['AILERON TRIM PCT', 'percent'],
      ['TRAILING EDGE FLAPS LEFT PERCENT', 'percent'],
      ['AUTOPILOT MASTER', 'bool'],
      ['AUTOPILOT FLIGHT DIRECTOR ACTIVE', 'bool'],
      ['AUTOPILOT YAW DAMPER', 'bool'],
      ['AUTOPILOT FLIGHT DIRECTOR PITCH', 'degrees'],
      ['AUTOPILOT FLIGHT DIRECTOR BANK', 'degrees'],
      ['AUTOPILOT HEADING LOCK', 'bool'],
      ['AUTOPILOT NAV1 LOCK', 'bool'],
      ['AUTOPILOT APPROACH HOLD', 'bool'],
      ['AUTOPILOT ALTITUDE LOCK', 'bool'],
      ['AUTOPILOT VERTICAL HOLD', 'bool'],
      ['AUTOPILOT FLIGHT LEVEL CHANGE', 'bool'],
      ['AUTOPILOT WING LEVELER', 'bool'],
      ['AUTOPILOT BACKCOURSE HOLD', 'bool'],
      ['AUTOPILOT HEADING LOCK DIR', 'degrees'],
      ['AUTOPILOT ALTITUDE LOCK VAR', 'feet'],
      ['AUTOPILOT VERTICAL HOLD VAR', 'feet per minute'],
      ['AUTOPILOT AIRSPEED HOLD VAR', 'knots'],
      ['GPS DRIVES NAV1', 'bool'],
    ];

    for (const [datum, units] of vars) {
      handle.addToDataDefinition(DATA_DEF_TELEMETRY, datum, units, SimConnectDataType.FLOAT64);
    }
    handle.addToDataDefinition(DATA_DEF_XPDR_STATE, 'TRANSPONDER STATE:1', 'enum', SimConnectDataType.FLOAT64);
    handle.addToDataDefinition(DATA_DEF_ALT_BUG, 'AUTOPILOT ALTITUDE LOCK VAR:1', 'feet', SimConnectDataType.FLOAT64);

    handle.mapClientEventToSimEvent(EVT_COM1_SWAP, 'COM_STBY_RADIO_SWAP');
    handle.mapClientEventToSimEvent(EVT_COM2_SWAP, 'COM2_RADIO_SWAP');
    handle.mapClientEventToSimEvent(EVT_NAV1_SWAP, 'NAV1_RADIO_SWAP');
    handle.mapClientEventToSimEvent(EVT_NAV2_SWAP, 'NAV2_RADIO_SWAP');
    handle.mapClientEventToSimEvent(EVT_COM1_STBY_HZ, 'COM_STBY_RADIO_SET_HZ');
    handle.mapClientEventToSimEvent(EVT_COM2_STBY_HZ, 'COM2_STBY_RADIO_SET_HZ');
    handle.mapClientEventToSimEvent(EVT_NAV1_STBY_HZ, 'NAV1_STBY_SET_HZ');
    handle.mapClientEventToSimEvent(EVT_NAV2_STBY_HZ, 'NAV2_STBY_SET_HZ');
    handle.mapClientEventToSimEvent(EVT_XPDR_SET, 'XPNDR_SET');
    handle.mapClientEventToSimEvent(EVT_XPDR_IDENT, 'XPNDR_IDENT_ON');
    handle.mapClientEventToSimEvent(EVT_KOHLSMAN_SET, 'KOHLSMAN_SET');
    handle.mapClientEventToSimEvent(EVT_HDG_BUG_SET, 'HEADING_BUG_SET');
    handle.mapClientEventToSimEvent(EVT_ALT_BUG_SET, 'AP_ALT_VAR_SET_ENGLISH');
    handle.mapClientEventToSimEvent(EVT_AP_ON, 'AP_MASTER');
    handle.mapClientEventToSimEvent(EVT_AP_OFF, 'AUTOPILOT_OFF');
    handle.mapClientEventToSimEvent(EVT_AILERON_SET, 'AILERON_SET');
    handle.mapClientEventToSimEvent(EVT_ELEVATOR_SET, 'ELEVATOR_SET');
    handle.mapClientEventToSimEvent(EVT_AP_FD_TOGGLE, 'TOGGLE_FLIGHT_DIRECTOR');
    handle.mapClientEventToSimEvent(EVT_AP_YD_TOGGLE, 'YAW_DAMPER_TOGGLE');
    handle.mapClientEventToSimEvent(EVT_AP_HDG_HOLD, 'AP_PANEL_HEADING_HOLD');
    handle.mapClientEventToSimEvent(EVT_AP_NAV_HOLD, 'AP_NAV1_HOLD');
    handle.mapClientEventToSimEvent(EVT_AP_APR_HOLD, 'AP_APR_HOLD');
    handle.mapClientEventToSimEvent(EVT_AP_ALT_HOLD, 'AP_ALT_HOLD');
    handle.mapClientEventToSimEvent(EVT_AP_VS_HOLD, 'AP_PANEL_VS_HOLD');
    handle.mapClientEventToSimEvent(EVT_AP_FLC_HOLD, 'FLIGHT_LEVEL_CHANGE');
    handle.mapClientEventToSimEvent(EVT_AP_WING_LEVELER, 'AP_WING_LEVELER');
    handle.mapClientEventToSimEvent(EVT_AP_TOGA, 'AUTO_THROTTLE_TO_GA');
    handle.mapClientEventToSimEvent(EVT_AP_VS_SET, 'AP_VS_VAR_SET_ENGLISH');
    handle.mapClientEventToSimEvent(EVT_AP_IAS_SET, 'AP_SPD_VAR_SET');
    handle.mapClientEventToSimEvent(EVT_AP_PITCH_UP, 'AP_PITCH_REF_INC_UP');
    handle.mapClientEventToSimEvent(EVT_AP_PITCH_DN, 'AP_PITCH_REF_INC_DN');
    handle.mapClientEventToSimEvent(EVT_VOR1_SET, 'VOR1_SET');
    handle.mapClientEventToSimEvent(EVT_VOR2_SET, 'VOR2_SET');
    handle.mapClientEventToSimEvent(EVT_TOGGLE_GPS_DRIVES_NAV1, 'TOGGLE_GPS_DRIVES_NAV1');

    handle.requestDataOnSimObject(
      DATA_REQ_TELEMETRY,
      DATA_DEF_TELEMETRY,
      SimConnectConstants.OBJECT_ID_USER,
      SimConnectPeriod.SIM_FRAME,
      0,
      0,
      0,
      0
    );
  }

  private emitDisconnected(): void {
    this.lastTelemetry = {
      ...this.lastTelemetry,
      timestampMs: Date.now(),
      simConnected: false,
      simSource: 'disconnected',
    };
    this.onTelemetry?.(this.lastTelemetry);
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connectOnce();
    }, 3000);
  }
}
