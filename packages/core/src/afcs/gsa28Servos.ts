import type { AfcsFmaState, SimTelemetry } from '@axis/protocol';

export interface Gsa28ServoOutput {
  aileronCmd: number; // -1..+1 (-16383..+16383 in SimConnect)
  elevatorCmd: number; // -1..+1
  elevatorTrimDelta: number; // -1..+1 slow trim offload
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * 50 Hz Garmin GSA 28 Smart Servo Cascaded PID Controller.
 * Drives MSFS aileron, elevator, and pitch trim directly while MSFS built-in
 * AUTOPILOT MASTER stays OFF (axis_servos mode) so Working Title G1000 NXi never fights guidance.
 */
export class Gsa28ServoLoop {
  private rollIntegrator = 0;
  private pitchIntegrator = 0;
  private prevBankDeg: number | null = null;
  private prevPitchDeg: number | null = null;

  public reset(): void {
    this.rollIntegrator = 0;
    this.pitchIntegrator = 0;
    this.prevBankDeg = null;
    this.prevPitchDeg = null;
  }

  public step(afcs: AfcsFmaState, telemetry: SimTelemetry, dtSec: number): Gsa28ServoOutput | null {
    if (!afcs.apEngaged || telemetry.onGround || dtSec <= 0) {
      this.reset();
      return null;
    }

    const dt = clamp(dtSec, 0.005, 0.1);

    // Roll axis PID (bank error -> aileron command)
    const bankErr = afcs.fdBankDeg - telemetry.bankDeg;
    const bankRate = this.prevBankDeg !== null ? (telemetry.bankDeg - this.prevBankDeg) / dt : 0;
    this.prevBankDeg = telemetry.bankDeg;
    this.rollIntegrator = clamp(this.rollIntegrator + bankErr * dt, -8, 8);

    const aileronCmd = clamp(bankErr * 0.028 + this.rollIntegrator * 0.008 - bankRate * 0.012, -0.65, 0.65);

    // Pitch axis PID (pitch error -> elevator command + auto-trim offload)
    const pitchErr = afcs.fdPitchDeg - telemetry.pitchDeg;
    const pitchRate = this.prevPitchDeg !== null ? (telemetry.pitchDeg - this.prevPitchDeg) / dt : 0;
    this.prevPitchDeg = telemetry.pitchDeg;
    this.pitchIntegrator = clamp(this.pitchIntegrator + pitchErr * dt, -6, 6);

    const elevatorCmd = clamp(pitchErr * 0.042 + this.pitchIntegrator * 0.014 - pitchRate * 0.018, -0.55, 0.55);

    // Slow auto-trim offload whenever sustained elevator deflection exceeds 8%
    const elevatorTrimDelta = Math.abs(elevatorCmd) > 0.08 ? clamp(elevatorCmd * 0.04, -0.02, 0.02) : 0;

    return {
      aileronCmd: Number(aileronCmd.toFixed(4)),
      elevatorCmd: Number(elevatorCmd.toFixed(4)),
      elevatorTrimDelta: Number(elevatorTrimDelta.toFixed(4)),
    };
  }
}
