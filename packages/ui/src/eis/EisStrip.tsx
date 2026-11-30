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
  const rpmState = e.rpm > a.rpmRedline ? 'red' : e.rpm > a.rpmGreenMax ? 'amber' : '';

  const oilPct = pct(e.oilPressPsi, 115);
  const oilState = e.oilPressPsi < 20 && e.rpm > 400 ? 'red' : e.oilPressPsi < 45 && e.rpm > 400 ? 'amber' : '';

  const fuelLPct = pct(e.fuelLeftGal, a.maxFuelPerTankGal);
  const fuelRPct = pct(e.fuelRightGal, a.maxFuelPerTankGal);
  const fuelState = e.fuelLeftGal + e.fuelRightGal < 10 ? 'red' : e.fuelLeftGal + e.fuelRightGal < 16 ? 'amber' : '';

  const maxCht = e.chtF.length > 0 ? Math.max(...e.chtF) : 0;
  const maxEgt = e.egtF.length > 0 ? Math.max(...e.egtF) : 0;

  return (
    <aside class="axis-eis-strip" aria-label="Engine Indication System">
      {a.hasManifoldPressure && e.manifoldPressureInHg !== null && (
        <div class="axis-eis-gauge">
          <div class="axis-eis-head">
            <span>MAN IN</span>
            <span>HG</span>
          </div>
          <div class="axis-eis-num">
            <span>{e.manifoldPressureInHg.toFixed(1)}</span>
          </div>
          <div class="axis-eis-track">
            <div
              class="axis-eis-fill"
              style={{ width: `${pct(e.manifoldPressureInHg, a.mapRedlineInHg ?? 30)}%` }}
            />
          </div>
        </div>
      )}

      <div class="axis-eis-gauge">
        <div class="axis-eis-head">
          <span>RPM</span>
          <span>{a.cylinders}CYL</span>
        </div>
        <div class={`axis-eis-num ${rpmState}`}>
          <span>{Math.round(e.rpm)}</span>
        </div>
        <div class="axis-eis-track">
          <div class={`axis-eis-fill ${rpmState}`} style={{ width: `${rpmPct}%` }} />
        </div>
      </div>

      <div class="axis-eis-gauge">
        <div class="axis-eis-head">
          <span>FFLOW</span>
          <span>GPH</span>
        </div>
        <div class="axis-eis-num">
          <span>{e.fuelFlowGph.toFixed(1)}</span>
        </div>
        <div class="axis-eis-track">
          <div class="axis-eis-fill cyan" style={{ width: `${pct(e.fuelFlowGph, 16)}%` }} />
        </div>
      </div>

      <div class="axis-eis-gauge">
        <div class="axis-eis-head">
          <span>OIL PSI</span>
          <span>°F</span>
        </div>
        <div class={`axis-eis-num ${oilState}`}>
          <span>{Math.round(e.oilPressPsi)}</span>
          <span class="axis-eis-unit">{Math.round(e.oilTempF)}°</span>
        </div>
        <div class="axis-eis-track">
          <div class={`axis-eis-fill ${oilState}`} style={{ width: `${oilPct}%` }} />
        </div>
      </div>

      <div class="axis-eis-gauge">
        <div class="axis-eis-head">
          <span>CHT / EGT</span>
          <span>MAX</span>
        </div>
        <div class="axis-eis-num">
          <span style={{ fontSize: '13px', color: '#25c200' }}>{Math.round(maxCht)}°</span>
          <span style={{ fontSize: '13px', color: '#4ae3ff' }}>{Math.round(maxEgt)}°</span>
        </div>
      </div>

      <div class="axis-eis-gauge">
        <div class="axis-eis-head">
          <span>FUEL QTY</span>
          <span>GAL</span>
        </div>
        <div class="axis-eis-dualbar">
          <div class="axis-eis-dualrow">
            <span>L</span>
            <div class="axis-eis-track">
              <div class={`axis-eis-fill ${fuelState}`} style={{ width: `${fuelLPct}%` }} />
            </div>
            <span>{e.fuelLeftGal.toFixed(1)}</span>
          </div>
          <div class="axis-eis-dualrow">
            <span>R</span>
            <div class="axis-eis-track">
              <div class={`axis-eis-fill ${fuelState}`} style={{ width: `${fuelRPct}%` }} />
            </div>
            <span>{e.fuelRightGal.toFixed(1)}</span>
          </div>
        </div>
      </div>

      <div class="axis-eis-gauge" style={{ marginTop: 'auto' }}>
        <div class="axis-eis-head">
          <span>MAIN BUS</span>
          <span>ALT</span>
        </div>
        <div class="axis-eis-num" style={{ fontSize: '13px' }}>
          <span>{e.busVolts.toFixed(1)}V</span>
          <span class="axis-eis-unit">
            {e.alternatorAmps >= 0 ? '+' : ''}
            {Math.round(e.alternatorAmps)}A
          </span>
        </div>
      </div>
    </aside>
  );
}
