import type { AxisState } from '@axis/protocol';

export interface EisStripProps {
  state: AxisState;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} A ${r} ${r} 0 ${largeArc} 0 ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
}

interface CircularDialProps {
  label: string;
  valueText: string;
  subText?: string;
  value: number;
  min: number;
  max: number;
  greenMin: number;
  greenMax: number;
  redMin: number;
  ticks: Array<{ val: number; lbl?: string }>;
}

function CircularGauge({
  label,
  valueText,
  subText,
  value,
  min,
  max,
  greenMin,
  greenMax,
  redMin,
  ticks,
}: CircularDialProps) {
  const cx = 50;
  const cy = 48;
  const r = 40;
  // Garmin AXIS EIS dials sweep from -145° (bottom-left) clockwise to +95° (right)
  const startDeg = -145;
  const endDeg = 95;
  const mapAngle = (v: number) => startDeg + (clamp((v - min) / (max - min), 0, 1) * (endDeg - startDeg));

  const needleDeg = mapAngle(value);
  const tip = polarToCartesian(cx, cy, r - 6, needleDeg);
  const baseL = polarToCartesian(cx, cy, 4, needleDeg - 90);
  const baseR = polarToCartesian(cx, cy, 4, needleDeg + 90);

  return (
    <div style={{ width: '100%', height: '86px', position: 'relative' }}>
      <svg viewBox="0 0 100 88" style={{ width: '100%', height: '100%', display: 'block' }}>
        {/* Dark metallic dial face */}
        <circle cx={cx} cy={cy} r={r + 2} fill="#141619" stroke="#505660" stroke-width="1.2" />
        <circle cx={cx} cy={cy} r={r - 2} fill="#0c0e11" />

        {/* Green normal operating arc */}
        <path
          d={describeArc(cx, cy, r - 4, mapAngle(greenMin), mapAngle(greenMax))}
          fill="none"
          stroke="#00c800"
          stroke-width="5.5"
        />

        {/* Redline tick */}
        <path
          d={describeArc(cx, cy, r - 4, mapAngle(redMin), endDeg)}
          fill="none"
          stroke="#ff2222"
          stroke-width="5.5"
        />

        {/* Outer white sweep outline */}
        <path d={describeArc(cx, cy, r - 1, startDeg, endDeg)} fill="none" stroke="#cfd4dc" stroke-width="1.2" />

        {/* Scale ticks + labels */}
        {ticks.map((tk, idx) => {
          const a = mapAngle(tk.val);
          const p1 = polarToCartesian(cx, cy, r - 8, a);
          const p2 = polarToCartesian(cx, cy, r - 1, a);
          const lp = polarToCartesian(cx, cy, r - 16, a);
          return (
            <g key={idx}>
              <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#ffffff" stroke-width={tk.lbl ? '1.4' : '0.9'} />
              {tk.lbl && (
                <text
                  x={lp.x}
                  y={lp.y + 3}
                  text-anchor="middle"
                  fill="#e4e8ee"
                  font-size="8.5"
                  font-weight="600"
                  font-family="Roboto, Segoe UI, sans-serif"
                >
                  {tk.lbl}
                </text>
              )}
            </g>
          );
        })}

        {/* Crisp white pointer needle */}
        <polygon
          points={`${tip.x.toFixed(1)},${tip.y.toFixed(1)} ${baseL.x.toFixed(1)},${baseL.y.toFixed(1)} ${baseR.x.toFixed(1)},${baseR.y.toFixed(1)}`}
          fill="#ffffff"
          stroke="#000000"
          stroke-width="0.6"
        />
        <circle cx={cx} cy={cy} r="4.5" fill="#2c3036" stroke="#8a9099" stroke-width="1" />

        {/* Sub-text bottom left (e.g., 24% power) */}
        {subText && (
          <text x="12" y="83" fill="#cfd4dc" font-size="9" font-weight="600" font-family="Roboto, Segoe UI, sans-serif">
            {subText}
          </text>
        )}

        {/* Label + digital readout bottom right (exact AXIS style!) */}
        <text x="97" y="65" text-anchor="end" fill="#c8cdd4" font-size="8.5" font-weight="600" font-family="Roboto, Segoe UI, sans-serif">
          {label}
        </text>
        <text x="97" y="83" text-anchor="end" fill="#ffffff" font-size="16" font-weight="700" font-family="Roboto, Segoe UI, sans-serif">
          {valueText}
        </text>
      </svg>
    </div>
  );
}

interface HorizontalSliderProps {
  label: string;
  valueText: string;
  pct: number;
  greenStartPct: number;
  greenEndPct: number;
  redStartPct?: number;
  lowRedEndPct?: number;
}

function HorizontalSliderGauge({
  label,
  valueText,
  pct,
  greenStartPct,
  greenEndPct,
  redStartPct = 92,
  lowRedEndPct = 0,
}: HorizontalSliderProps) {
  const ptr = clamp(pct, 2, 98);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', lineHeight: 1.05 }}>
        <span style={{ fontSize: '9.5px', fontWeight: 600, color: '#d0d5dd' }}>{label}</span>
        <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#ffffff' }}>{valueText}</span>
      </div>
      <div style={{ position: 'relative', height: '12px' }}>
        {/* Slider track */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: '5px',
            height: '5px',
            background: '#4a4f57',
            borderRadius: '1px',
            overflow: 'hidden',
          }}
        >
          {lowRedEndPct > 0 && (
            <div style={{ position: 'absolute', left: 0, width: `${lowRedEndPct}%`, height: '100%', background: '#ff2424' }} />
          )}
          <div
            style={{
              position: 'absolute',
              left: `${greenStartPct}%`,
              width: `${Math.max(0, greenEndPct - greenStartPct)}%`,
              height: '100%',
              background: '#00d400',
            }}
          />
          {redStartPct < 100 && (
            <div
              style={{
                position: 'absolute',
                left: `${redStartPct}%`,
                right: 0,
                height: '100%',
                background: '#ff2424',
              }}
            />
          )}
        </div>
        {/* White downward pointer triangle */}
        <svg
          width="10"
          height="9"
          viewBox="0 0 10 9"
          style={{ position: 'absolute', left: `calc(${ptr}% - 5px)`, top: 0 }}
        >
          <polygon points="5,8.5 0.5,0.5 9.5,0.5" fill="#ffffff" stroke="#000000" stroke-width="0.9" />
        </svg>
      </div>
    </div>
  );
}

/**
 * Hardware-accurate Garmin AXIS left EIS Strip modeled directly from `01_full_pfd.png`:
 * - Circular analog MAN IN (C182T) & RPM dial gauges
 * - Linear green/red horizontal slider bars with white pointer triangles
 * - Vertical dual cyan/blue Fuel Tank columns with central totalizer
 * - Inline mini CHT (green) + EGT (cyan) paired cylinder bar graph
 * - Clean bottom electrical readout stack
 */
export function EisStrip({ state }: EisStripProps) {
  const e = state.telemetry.engine;
  const a = state.airframe;

  const fuelLPct = clamp((e.fuelLeftGal / a.maxFuelPerTankGal) * 100, 0, 100);
  const fuelRPct = clamp((e.fuelRightGal / a.maxFuelPerTankGal) * 100, 0, 100);
  const totalFuel = e.fuelLeftGal + e.fuelRightGal;

  const maxCht = e.chtF.length ? Math.max(...e.chtF) : 0;
  const maxChtIdx = e.chtF.indexOf(maxCht) + 1;
  const maxEgt = e.egtF.length ? Math.max(...e.egtF) : 0;
  const maxEgtIdx = e.egtF.indexOf(maxEgt) + 1;

  const rpmScaleMax = a.id === 'c182t_g1000' ? 2800 : 3000;
  const estPctPower = Math.round(clamp((e.rpm / a.rpmRedline) * 75, 0, 100));

  return (
    <aside class="axis-eis-strip" aria-label="Garmin AXIS Engine Indication System">
      {/* 1. Circular MAN IN Gauge (shown for constant-speed CT182T) */}
      {a.hasManifoldPressure && e.manifoldPressureInHg !== null && (
        <CircularGauge
          label="MAN IN"
          valueText={e.manifoldPressureInHg.toFixed(1)}
          subText={`${estPctPower}%`}
          value={e.manifoldPressureInHg}
          min={10}
          max={35}
          greenMin={15}
          greenMax={25}
          redMin={29.5}
          ticks={[
            { val: 10, lbl: '10' },
            { val: 15, lbl: '15' },
            { val: 20, lbl: '20' },
            { val: 25, lbl: '25' },
            { val: 30, lbl: '30' },
            { val: 35, lbl: '35' },
          ]}
        />
      )}

      {/* 2. Circular RPM Gauge */}
      <CircularGauge
        label="RPM"
        valueText={String(Math.round(e.rpm))}
        value={e.rpm}
        min={0}
        max={rpmScaleMax}
        greenMin={a.rpmGreenMin}
        greenMax={a.rpmGreenMax}
        redMin={a.rpmRedline}
        ticks={[
          { val: 0, lbl: '0' },
          { val: 600, lbl: '6' },
          { val: 1200, lbl: '12' },
          { val: 1800, lbl: '18' },
          { val: 2400, lbl: '24' },
          ...(rpmScaleMax >= 3000 ? [{ val: 3000, lbl: '30' }] : []),
        ]}
      />

      {/* 3. FUEL GPH Slider */}
      <HorizontalSliderGauge
        label="FUEL GPH"
        valueText={e.fuelFlowGph.toFixed(1)}
        pct={(e.fuelFlowGph / (a.id === 'c182t_g1000' ? 20 : 15)) * 100}
        greenStartPct={5}
        greenEndPct={88}
        redStartPct={95}
      />

      {/* 4. Vertical Dual Fuel Tank Columns + Totalizer */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '24px 1fr 24px',
          alignItems: 'center',
          gap: '4px',
          padding: '2px 2px',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
          <span style={{ fontSize: '11px', fontWeight: 700, color: '#ffffff' }}>
            {Math.round(e.fuelLeftGal)}
          </span>
          <div
            style={{
              width: '12px',
              height: '44px',
              background: '#1c2026',
              border: '1px solid #5c636e',
              position: 'relative',
              display: 'flex',
              alignItems: 'flex-end',
            }}
          >
            <div style={{ width: '100%', height: `${fuelLPct}%`, background: '#00a8ff' }} />
            <div style={{ position: 'absolute', left: '-3px', bottom: 0, width: '3px', height: '7px', background: '#ff2424' }} />
            <div style={{ position: 'absolute', left: '-3px', bottom: '7px', width: '3px', height: '7px', background: '#ffbe00' }} />
          </div>
        </div>

        <div style={{ textAlign: 'center', lineHeight: 1.15 }}>
          <div style={{ fontSize: '9.5px', fontWeight: 600, color: '#c8cdd4' }}>FUEL</div>
          <div style={{ fontSize: '9.5px', fontWeight: 600, color: '#c8cdd4' }}>GAL</div>
          <div style={{ fontSize: '13px', fontWeight: 700, color: '#ffffff' }}>{Math.round(totalFuel)}</div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
          <span style={{ fontSize: '11px', fontWeight: 700, color: '#ffffff' }}>
            {Math.round(e.fuelRightGal)}
          </span>
          <div
            style={{
              width: '12px',
              height: '44px',
              background: '#1c2026',
              border: '1px solid #5c636e',
              position: 'relative',
              display: 'flex',
              alignItems: 'flex-end',
            }}
          >
            <div style={{ width: '100%', height: `${fuelRPct}%`, background: '#00a8ff' }} />
            <div style={{ position: 'absolute', right: '-3px', bottom: 0, width: '3px', height: '7px', background: '#ff2424' }} />
            <div style={{ position: 'absolute', right: '-3px', bottom: '7px', width: '3px', height: '7px', background: '#ffbe00' }} />
          </div>
        </div>
      </div>

      {/* 5. OIL PSI & OIL °F Sliders */}
      <HorizontalSliderGauge
        label="OIL PSI"
        valueText={String(Math.round(e.oilPressPsi))}
        pct={(e.oilPressPsi / 115) * 100}
        lowRedEndPct={18}
        greenStartPct={43}
        greenEndPct={78}
        redStartPct={92}
      />

      <HorizontalSliderGauge
        label="OIL °F"
        valueText={String(Math.round(e.oilTempF))}
        pct={((e.oilTempF - 60) / 200) * 100}
        greenStartPct={20}
        greenEndPct={85}
        redStartPct={93}
      />

      {/* 6. Inline Mini CHT (Green) + EGT (Cyan) Cylinder Bar Chart */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '1px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9.5px', fontWeight: 700 }}>
          <span style={{ color: '#cfd4dc' }}>CHT °F ({maxChtIdx || 1})</span>
          <span style={{ color: '#00e600' }}>{Math.round(maxCht)}</span>
        </div>

        <div
          style={{
            height: '38px',
            border: '1px solid #b5bcc4',
            background: '#050608',
            display: 'flex',
            alignItems: 'flex-end',
            gap: '3px',
            padding: '4px 3px 0 6px',
            position: 'relative',
          }}
        >
          {/* Left vertical red/yellow CHT scale */}
          <div style={{ position: 'absolute', left: 0, top: 0, width: '3px', height: '10px', background: '#ff2424' }} />
          <div style={{ position: 'absolute', left: 0, top: '10px', width: '3px', height: '9px', background: '#ffbe00' }} />

          {e.chtF.map((cht, i) => {
            const egt = e.egtF[i] ?? 0;
            const cPct = clamp(((cht - 100) / 400) * 100, 10, 100);
            const ePct = clamp(((egt - 900) / 800) * 100, 10, 100);
            return (
              <div
                key={i}
                style={{
                  flex: 1,
                  height: '100%',
                  display: 'flex',
                  alignItems: 'flex-end',
                  gap: '1px',
                }}
              >
                <div style={{ flex: 1, height: `${cPct}%`, background: '#18b800', borderTop: '1.5px solid #9eff8a' }} />
                <div style={{ flex: 1, height: `${ePct}%`, background: '#008fd6', borderTop: '1.5px solid #66ebff' }} />
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9.5px', fontWeight: 700 }}>
          <span style={{ color: '#cfd4dc' }}>EGT °F ({maxEgtIdx || 1})</span>
          <span style={{ color: '#38d8ff' }}>{Math.round(maxEgt)}</span>
        </div>
      </div>

      {/* 7. Bottom Electrical Readout Stack */}
      <div
        style={{
          marginTop: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '1px',
          fontSize: '9.5px',
          lineHeight: 1.22,
          paddingTop: '2px',
          borderTop: '1px solid #22252a',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#c4c9d1' }}>MAIN VOLTS</span>
          <strong style={{ color: '#ffffff' }}>{e.busVolts.toFixed(1)}</strong>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#c4c9d1' }}>ALT AMPS</span>
          <strong style={{ color: '#ffffff' }}>{Math.round(e.alternatorAmps)}</strong>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#c4c9d1' }}>BATT AMPS</span>
          <strong style={{ color: '#ffffff' }}>{Math.round(e.batteryAmps)}</strong>
        </div>
      </div>
    </aside>
  );
}
