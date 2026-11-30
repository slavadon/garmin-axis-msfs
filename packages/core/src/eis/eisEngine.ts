import {
  type AirframeLimitsSummary,
  type AlertItem,
  type CylinderLeanState,
  type EisComputerState,
  type FlightPlanState,
  type LeanAssistMode,
  type SimTelemetry,
  createInitialEisState,
} from '@axis/protocol';

const PEAK_DROP_THRESHOLD_F = 15; // Garmin Lean Assist detects peak once EGT drops 15 deg F from max

/**
 * Pure TypeScript Garmin AXIS EIS Engine:
 * - True per-cylinder Lean Assist Peak-Find state machine (First / Last peak tags, ΔEGT LOP/ROP)
 * - Fuel Computer totalizer (GAL REM, GAL USED, ENDUR, RNG, GAL AT DEST, NM/GAL)
 * - CAS Exceedance alerting with hysteresis, acknowledge (Close), and per-alert Inhibit
 */
export class EisEngine {
  private state: EisComputerState;
  private maxEgtTracker: number[] = [];
  private peakOrderCounter = 0;
  private fuelInitialized = false;
  private lastUpdateMs: number | null = null;
  private inhibitedIds = new Set<string>();
  private ackedIds = new Set<string>();
  private prevActiveIds = new Set<string>();

  public constructor(cylinderCount: 4 | 6 = 4, totalFuelGal = 40) {
    this.state = createInitialEisState(cylinderCount, totalFuelGal);
    this.maxEgtTracker = Array(cylinderCount).fill(0);
  }

  public getState(): EisComputerState {
    return this.state;
  }

  public resetForAirframe(cylinderCount: 4 | 6, totalFuelGal: number): EisComputerState {
    this.state = createInitialEisState(cylinderCount, totalFuelGal);
    this.maxEgtTracker = Array(cylinderCount).fill(0);
    this.peakOrderCounter = 0;
    this.fuelInitialized = false;
    return this.state;
  }

  public setLeanMode(mode: LeanAssistMode): EisComputerState {
    if (this.state.leanMode !== mode) {
      this.state.leanMode = mode;
      this.resetLean();
    }
    return this.state;
  }

  public resetLean(): EisComputerState {
    this.peakOrderCounter = 0;
    this.state.firstPeakCyl = null;
    this.state.lastPeakCyl = null;
    this.maxEgtTracker = this.state.cylinders.map((c) => c.egtF);
    for (const c of this.state.cylinders) {
      c.peakEgtF = null;
      c.deltaFromPeakF = null;
      c.peaked = false;
      c.peakOrder = null;
    }
    return this.state;
  }

  public adjustFuel(
    action: 'FULL' | 'TABS' | 'DELTA' | 'SYNC' | 'RESET_USED',
    telemetry: SimTelemetry,
    airframe: AirframeLimitsSummary,
    deltaGal = 0
  ): EisComputerState {
    const maxTotal = airframe.maxFuelPerTankGal * 2;
    this.fuelInitialized = true;
    switch (action) {
      case 'FULL':
        this.state.fuel.fuelRemainingGal = Number(maxTotal.toFixed(1));
        this.state.fuel.fuelUsedGal = 0;
        break;
      case 'TABS':
        this.state.fuel.fuelRemainingGal = Number((maxTotal * 0.68).toFixed(1));
        this.state.fuel.fuelUsedGal = 0;
        break;
      case 'SYNC':
        this.state.fuel.fuelRemainingGal = Number(
          (telemetry.engine.fuelLeftGal + telemetry.engine.fuelRightGal).toFixed(1)
        );
        break;
      case 'DELTA':
        this.state.fuel.fuelRemainingGal = Number(
          Math.max(0, Math.min(maxTotal, this.state.fuel.fuelRemainingGal + deltaGal)).toFixed(1)
        );
        break;
      case 'RESET_USED':
        this.state.fuel.fuelUsedGal = 0;
        break;
    }
    return this.state;
  }

  public acknowledgeAll(): void {
    for (const id of this.prevActiveIds) {
      this.ackedIds.add(id);
    }
  }

  public inhibitAlert(alertId: string): void {
    this.inhibitedIds.add(alertId);
    this.ackedIds.add(alertId);
    this.state.inhibitedAlertIds = [...this.inhibitedIds];
  }

  public update(
    telemetry: SimTelemetry,
    airframe: AirframeLimitsSummary,
    flightPlan: FlightPlanState,
    nowMs: number
  ): { eis: EisComputerState; alerts: AlertItem[] } {
    const eng = telemetry.engine;
    const cylCount = Math.max(4, Math.min(6, airframe.cylinders || eng.chtF.length || 4));

    if (this.state.cylinders.length !== cylCount) {
      this.state.cylinders = Array.from({ length: cylCount }, (_, i) => ({
        cylIndex: i + 1,
        chtF: eng.chtF[i] ?? 250,
        egtF: eng.egtF[i] ?? 1100,
        peakEgtF: null,
        deltaFromPeakF: null,
        peaked: false,
        peakOrder: null,
      }));
      this.maxEgtTracker = this.state.cylinders.map((c) => c.egtF);
    }

    // 1. Update Per-Cylinder CHT/EGT & Lean Assist Peak-Find
    let minCht = Infinity;
    let maxCht = -Infinity;
    let minEgt = Infinity;
    let maxEgt = -Infinity;
    let hottestChtCyl = 1;
    let hottestEgtCyl = 1;

    for (let i = 0; i < cylCount; i++) {
      const cht = Math.round(eng.chtF[i] ?? eng.chtF[0] ?? 250);
      const egt = Math.round(eng.egtF[i] ?? eng.egtF[0] ?? 1100);
      const c: CylinderLeanState = this.state.cylinders[i];
      c.chtF = cht;
      c.egtF = egt;

      if (cht < minCht) minCht = cht;
      if (cht > maxCht) {
        maxCht = cht;
        hottestChtCyl = i + 1;
      }
      if (egt < minEgt) minEgt = egt;
      if (egt > maxEgt) {
        maxEgt = egt;
        hottestEgtCyl = i + 1;
      }

      if (this.state.leanMode === 'LEAN') {
        if (!c.peaked) {
          if (egt > (this.maxEgtTracker[i] ?? 0)) {
            this.maxEgtTracker[i] = egt;
          } else if (this.maxEgtTracker[i] >= 900 && this.maxEgtTracker[i] - egt >= PEAK_DROP_THRESHOLD_F) {
            c.peaked = true;
            c.peakEgtF = this.maxEgtTracker[i];
            this.peakOrderCounter += 1;
            c.peakOrder = this.peakOrderCounter;
            if (this.state.firstPeakCyl === null) {
              this.state.firstPeakCyl = i + 1;
            }
            this.state.lastPeakCyl = i + 1;
          }
        }
        if (c.peaked && c.peakEgtF !== null) {
          c.deltaFromPeakF = Math.round(egt - c.peakEgtF);
        } else {
          c.deltaFromPeakF = null;
        }
      }
    }

    this.state.hottestChtCyl = hottestChtCyl;
    this.state.hottestEgtCyl = hottestEgtCyl;
    this.state.chtSpreadF = Math.max(0, Math.round(maxCht - minCht));
    this.state.egtSpreadF = Math.max(0, Math.round(maxEgt - minEgt));
    this.state.carbTempF = Math.round(telemetry.oatC * 1.8 + 32 + 12);

    // 2. Fuel Computer Totalizer
    const measuredFuelGal = Math.max(0, eng.fuelLeftGal + eng.fuelRightGal);
    if (!this.fuelInitialized) {
      this.state.fuel.fuelRemainingGal = Number(measuredFuelGal.toFixed(1));
      this.fuelInitialized = true;
    }

    const dtSec =
      this.lastUpdateMs !== null ? Math.max(0, Math.min(2.0, (nowMs - this.lastUpdateMs) / 1000)) : 0;
    this.lastUpdateMs = nowMs;

    const gph = Math.max(0, eng.fuelFlowGph);
    if (dtSec > 0 && gph > 0.05) {
      const burned = (gph / 3600) * dtSec;
      this.state.fuel.fuelUsedGal = Number((this.state.fuel.fuelUsedGal + burned).toFixed(3));
      this.state.fuel.fuelRemainingGal = Number(Math.max(0, this.state.fuel.fuelRemainingGal - burned).toFixed(3));
    }

    this.state.fuel.fuelFlowGph = Number(gph.toFixed(1));
    if (gph >= 0.4) {
      const endurSec = Math.round((this.state.fuel.fuelRemainingGal / gph) * 3600);
      this.state.fuel.enduranceSec = endurSec;
      if (telemetry.groundSpeedKt >= 25) {
        this.state.fuel.rangeNm = Math.round((endurSec / 3600) * telemetry.groundSpeedKt);
        this.state.fuel.economyNmPerGal = Number((telemetry.groundSpeedKt / gph).toFixed(1));
      } else {
        this.state.fuel.rangeNm = null;
        this.state.fuel.economyNmPerGal = null;
      }

      // Compute Fuel Remaining at Destination from active Flight Plan total distance
      const lastWp =
        flightPlan.waypoints.length > 0 && flightPlan.activeLegIndex >= 0
          ? flightPlan.waypoints[flightPlan.waypoints.length - 1]
          : null;
      if (lastWp && lastWp.cumDistNm !== null && telemetry.groundSpeedKt >= 25) {
        const hrsToDest = lastWp.cumDistNm / telemetry.groundSpeedKt;
        const galNeeded = hrsToDest * gph;
        this.state.fuel.galAtDest = Number((this.state.fuel.fuelRemainingGal - galNeeded).toFixed(1));
      } else {
        this.state.fuel.galAtDest = null;
      }
    } else {
      this.state.fuel.enduranceSec = null;
      this.state.fuel.rangeNm = null;
      this.state.fuel.economyNmPerGal = null;
      this.state.fuel.galAtDest = null;
    }

    // 3. Evaluate CAS Exceedances & System Alerts (SAW)
    const rawAlerts: Array<{ id: string; severity: AlertItem['severity']; message: string }> = [];
    const engineRunning = telemetry.simConnected && eng.rpm > 450;

    if (engineRunning && eng.oilPressPsi < 25) {
      rawAlerts.push({ id: 'OIL_PRESS_LOW', severity: 'WARNING', message: 'OIL PRESS' });
    }
    if (engineRunning && eng.oilTempF > 245) {
      rawAlerts.push({ id: 'OIL_TEMP_HIGH', severity: 'WARNING', message: 'OIL TEMP' });
    }
    if (engineRunning && eng.rpm > airframe.rpmRedline + 25) {
      rawAlerts.push({ id: 'RPM_HIGH', severity: 'WARNING', message: 'RPM HIGH' });
    }
    if (engineRunning && maxCht > 460) {
      rawAlerts.push({ id: 'CHT_HIGH', severity: 'WARNING', message: 'CHT HIGH' });
    } else if (engineRunning && maxCht > 420) {
      rawAlerts.push({ id: 'CHT_CAUT', severity: 'CAUTION', message: 'CHT HIGH' });
    }
    if (telemetry.simConnected && measuredFuelGal < 6.0) {
      rawAlerts.push({ id: 'LOW_FUEL', severity: 'CAUTION', message: 'LOW FUEL' });
    }
    if (engineRunning && (eng.busVolts < 12.0 || (eng.busVolts > 16.0 && eng.busVolts < 24.0))) {
      rawAlerts.push({ id: 'LOW_VOLTS', severity: 'CAUTION', message: 'LOW VOLTS' });
    }
    if (telemetry.simConnected && !telemetry.onGround && telemetry.radios.xpdrMode === 'STBY') {
      rawAlerts.push({ id: 'XPDR_STBY', severity: 'CAUTION', message: 'XPDR STBY' });
    }

    const activeIds = new Set(rawAlerts.map((a) => a.id));
    // Clear ack when condition resolves so future re-occurrence alerts properly
    for (const prevId of this.prevActiveIds) {
      if (!activeIds.has(prevId)) {
        this.ackedIds.delete(prevId);
      }
    }
    this.prevActiveIds = activeIds;

    const alerts: AlertItem[] = rawAlerts
      .filter((a) => !this.inhibitedIds.has(a.id))
      .map((a) => ({
        id: a.id,
        severity: a.severity,
        message: a.message,
        acknowledged: this.ackedIds.has(a.id),
        timestampMs: nowMs,
      }));

    return { eis: this.state, alerts };
  }
}
