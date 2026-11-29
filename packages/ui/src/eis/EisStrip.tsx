import type { AxisState } from '@axis/protocol';

export interface EisStripProps {
  state: AxisState;
}

function pct(val: number, max: number): number {
  if (max <= 0) return 0;
  return Math.max(0, Math.min(100, (val / max) * 100));
}

export function EisStrip({ state }: EisStripProps) {
  const e = state.telemetry.engine;
  const a = state.airframe;
  const rpmPct = pct(e.rpm, a.rpmRedline);
  const rpmClass = e.rpm > a.rpmRedline ? 'red' : e.rpm > a.rpmGreenMax ? 'amber' : '';

  const totalFuel = e.fuelLeftGal + e.fuelRightGal;
  const maxFuel = a.maxFuelPerTankGal * 2;
  const fuelClass = totalFuel < 10 ? 'red' : totalFuel < 16 ? 'amber' : '';

  return (
    <aside class="axis-eis-strip" aria-label="Engine Indication System">
      <div class="axis-eis-title">
        EIS · {a.cylinders}CYL
      </div>

      {a.hasManifoldPressure && e.manifoldPressureInHg !== null && (
        <div class="axis-eis-metric">
          <div class="axis-eis-metric-head">
            <span>MAN IN</span>
            <span>HG</span>
          </div>
          <div class="axis-eis-metric-val">{e.manifoldPressureInHg.toFixed(1)}</div>
          <div class="axis-bar-track">
            <div
              class="axis-bar-fill"
              style={{ width: `${pct(e.manifoldPressureInHg, a.mapRedlineInHg ?? 30)}%` }}
            />
          </div>
        </div>
      )}

      <div class="axis-eis-metric">
        <div class="axis-eis-metric-head">
          <span>RPM</span>
          <span>{a.rpmRedline}</span>
        </div>
        <div class="axis-eis-metric-val">{Math.round(e.rpm)}</div>
        <div class="axis-bar-track">
          <div class={`axis-bar-fill ${rpmClass}`} style={{ width: `${rpmPct}%` }} />
        </div>
      </div>

      <div class="axis-eis-metric">
        <div class="axis-eis-metric-head">
          <span>FFLOW</span>
          <span>GPH</span>
        </div>
        <div class="axis-eis-metric-val">{e.fuelFlowGph.toFixed(1)}</div>
      </div>

      <div class="axis-eis-metric">
        <div class="axis-eis-metric-head">
          <span>OIL P / T</span>
          <span>PSI</span>
        </div>
        <div class="axis-eis-metric-val">
          {Math.round(e.oilPressPsi)} / {Math.round(e.oilTempF)}°
        </div>
      </div>

      <div class="axis-eis-metric">
        <div class="axis-eis-metric-head">
          <span>FUEL L/R</span>
          <span>GAL</span>
        </div>
        <div class="axis-eis-metric-val">
          {e.fuelLeftGal.toFixed(1)} / {e.fuelRightGal.toFixed(1)}
        </div>
        <div class="axis-bar-track">
          <div class={`axis-bar-fill ${fuelClass}`} style={{ width: `${pct(totalFuel, maxFuel)}%` }} />
        </div>
      </div>

      <div class="axis-eis-metric">
        <div class="axis-eis-metric-head">
          <span>BUS V</span>
          <span>AMP</span>
        </div>
        <div class="axis-eis-metric-val">
          {e.busVolts.toFixed(1)}V · {e.alternatorAmps >= 0 ? '+' : ''}
          {Math.round(e.alternatorAmps)}A
        </div>
      </div>
    </aside>
  );
}
