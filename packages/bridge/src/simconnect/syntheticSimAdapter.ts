import { type AirframeId, type SimTelemetry, createInitialTelemetry } from '@axis/protocol';
import type { SimWriteEvent } from '@axis/core';
import type { SimAdapter } from './simAdapter.js';

/**
 * Deterministic 50 Hz kinematic flight simulator for C172 / C182T.
 * Allows developing, testing, and demoing Garmin AXIS end-to-end without MSFS running.
 */
export class SyntheticSimAdapter implements SimAdapter {
  public readonly kind = 'mock' as const;
  private timer: NodeJS.Timeout | null = null;
  private airframeId: AirframeId;
  private telemetry: SimTelemetry;
  private simTimeSec = 0;

  constructor(airframeId: AirframeId = 'c172_g1000') {
    this.airframeId = airframeId;
    this.telemetry = this.makeAirborneBaseline(airframeId);
  }

  public start(onTelemetry: (telemetry: SimTelemetry) => void): void {
    this.stop();
    const dt = 0.02; // 50 Hz
    this.timer = setInterval(() => {
      this.simTimeSec += dt;
      this.step(dt);
      onTelemetry(this.cloneTelemetry());
    }, 20);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public setAirframe(airframeId: AirframeId): void {
    this.airframeId = airframeId;
    const prevRadios = { ...this.telemetry.radios };
    this.telemetry = this.makeAirborneBaseline(airframeId);
    this.telemetry.radios = prevRadios;
  }

  public sendWriteEvent(event: SimWriteEvent): void {
    const r = this.telemetry.radios;
    switch (event.type) {
      case 'COM_SWAP':
        if (event.radio === 1) {
          [r.com1ActiveKhz, r.com1StandbyKhz] = [r.com1StandbyKhz, r.com1ActiveKhz];
        } else {
          [r.com2ActiveKhz, r.com2StandbyKhz] = [r.com2StandbyKhz, r.com2ActiveKhz];
        }
        break;
      case 'COM_SET_STANDBY':
        if (event.radio === 1) r.com1StandbyKhz = event.freqKhz;
        else r.com2StandbyKhz = event.freqKhz;
        break;
      case 'NAV_SWAP':
        if (event.radio === 1) {
          [r.nav1ActiveKhz, r.nav1StandbyKhz] = [r.nav1StandbyKhz, r.nav1ActiveKhz];
        } else {
          [r.nav2ActiveKhz, r.nav2StandbyKhz] = [r.nav2StandbyKhz, r.nav2ActiveKhz];
        }
        break;
      case 'NAV_SET_STANDBY':
        if (event.radio === 1) r.nav1StandbyKhz = event.freqKhz;
        else r.nav2StandbyKhz = event.freqKhz;
        break;
      case 'XPDR_SET_CODE':
        r.xpdrCode = event.code;
        break;
      case 'XPDR_SET_MODE':
        r.xpdrMode = event.mode;
        break;
      case 'XPDR_IDENT':
        r.xpdrIdent = true;
        setTimeout(() => {
          this.telemetry.radios.xpdrIdent = false;
        }, 5000);
        break;
      case 'BARO_SET_INHG':
        this.telemetry.baroInHg = event.baroInHg;
        break;
      default:
        break;
    }
  }

  private makeAirborneBaseline(airframeId: AirframeId): SimTelemetry {
    const base = createInitialTelemetry(airframeId);
    const is182 = airframeId === 'c182t_g1000';
    base.simConnected = true;
    base.simSource = 'mock';
    base.onGround = false;
    base.indicatedAltFt = 3500;
    base.pressureAltFt = 3500;
    base.radarAltFt = 2700;
    base.iasKt = is182 ? 128 : 108;
    base.tasKt = is182 ? 136 : 114;
    base.groundSpeedKt = is182 ? 140 : 118;
    base.headingMagDeg = 270;
    base.headingTrueDeg = 268;
    base.trackTrueDeg = 270;
    base.windDirTrueDeg = 240;
    base.windSpeedKt = 12;
    base.oatC = 11;
    base.engine.rpm = is182 ? 2300 : 2450;
    base.engine.manifoldPressureInHg = is182 ? 22.5 : null;
    base.engine.fuelFlowGph = is182 ? 12.6 : 8.4;
    base.engine.oilPressPsi = 72;
    base.engine.oilTempF = 186;
    base.engine.chtF = is182 ? [342, 355, 348, 360, 351, 345] : [338, 350, 346, 341];
    base.engine.egtF = is182
      ? [1365, 1392, 1380, 1410, 1388, 1372]
      : [1340, 1368, 1355, 1348];
    base.engine.busVolts = 28.1;
    base.engine.alternatorAmps = 22;
    base.engine.batteryAmps = 1.2;
    return base;
  }

  private step(dt: number): void {
    const t = this.simTimeSec;
    const is182 = this.airframeId === 'c182t_g1000';
    const baseIas = is182 ? 128 : 108;

    // Gentle banked S-turns & smooth pitch/altitude oscillation around 3,500 ft
    const bankDeg = 14 * Math.sin(t * 0.22);
    const pitchDeg = 2.2 + 2.8 * Math.sin(t * 0.31);
    const turnRate = (bankDeg * 3.0) / 18.0; // deg/s

    this.telemetry.timestampMs = Date.now();
    this.telemetry.bankDeg = bankDeg;
    this.telemetry.pitchDeg = pitchDeg;
    this.telemetry.turnRateDegPerSec = turnRate;
    this.telemetry.slipSkidBall = 0.06 * Math.sin(t * 0.9);
    this.telemetry.headingMagDeg = (this.telemetry.headingMagDeg + turnRate * dt + 360) % 360;
    this.telemetry.headingTrueDeg = (this.telemetry.headingMagDeg - 2 + 360) % 360;
    this.telemetry.trackTrueDeg = (this.telemetry.headingTrueDeg + 2.5) % 360;

    const vsFpm = (pitchDeg - 2.0) * 180;
    this.telemetry.verticalSpeedFpm = vsFpm;
    this.telemetry.indicatedAltFt = Math.max(1200, this.telemetry.indicatedAltFt + (vsFpm / 60) * dt);
    this.telemetry.pressureAltFt = this.telemetry.indicatedAltFt;
    this.telemetry.radarAltFt = Math.max(0, this.telemetry.indicatedAltFt - 800);

    this.telemetry.iasKt = baseIas - (pitchDeg - 2.0) * 2.5 + 1.2 * Math.sin(t * 0.5);
    this.telemetry.tasKt = this.telemetry.iasKt * 1.06;
    this.telemetry.groundSpeedKt = this.telemetry.tasKt + 4;

    // Integrate lat/lon along track
    const nmPerSec = this.telemetry.groundSpeedKt / 3600;
    const trkRad = (this.telemetry.trackTrueDeg * Math.PI) / 180;
    const dLat = (nmPerSec * dt * Math.cos(trkRad)) / 60;
    const dLon =
      (nmPerSec * dt * Math.sin(trkRad)) /
      (60 * Math.max(0.2, Math.cos((this.telemetry.latDeg * Math.PI) / 180)));
    this.telemetry.latDeg += dLat;
    this.telemetry.lonDeg += dLon;

    // Subtle realistic engine jitter + fuel burn
    const burnGal = (this.telemetry.engine.fuelFlowGph / 3600) * dt;
    this.telemetry.engine.fuelLeftGal = Math.max(2, this.telemetry.engine.fuelLeftGal - burnGal * 0.5);
    this.telemetry.engine.fuelRightGal = Math.max(2, this.telemetry.engine.fuelRightGal - burnGal * 0.5);
    this.telemetry.engine.rpm = (is182 ? 2300 : 2450) + 12 * Math.sin(t * 1.4);
    if (is182) {
      this.telemetry.engine.manifoldPressureInHg = 22.5 + 0.25 * Math.sin(t * 0.7);
    }
    this.telemetry.radios.nav1CdiDeflection = 0.35 * Math.sin(t * 0.18);
  }

  private cloneTelemetry(): SimTelemetry {
    return {
      ...this.telemetry,
      engine: {
        ...this.telemetry.engine,
        chtF: [...this.telemetry.engine.chtF],
        egtF: [...this.telemetry.engine.egtF],
      },
      radios: { ...this.telemetry.radios },
      controls: { ...this.telemetry.controls },
    };
  }
}
