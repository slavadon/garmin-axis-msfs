import type { AirframeId, SimTelemetry } from '@axis/protocol';
import type { SimWriteEvent } from '@axis/core';

export interface SimAdapter {
  readonly kind: 'msfs' | 'mock';
  start(onTelemetry: (telemetry: SimTelemetry) => void): void;
  stop(): void;
  setAirframe(airframeId: AirframeId): void;
  sendWriteEvent(event: SimWriteEvent): void;
}
