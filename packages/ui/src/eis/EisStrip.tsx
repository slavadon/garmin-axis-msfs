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
  const cx = 64;
  const cy = 58;
  const r = 52;
  // Garmin AXIS EIS dials sweep from -145° (bottom-left) clockwise to +95° (right)
  const startDeg = -145;
  const endDeg = 95;
  const mapAngle = (v: number) => startDeg + clamp((v - min) / (max - min), 0, 1) * (endDeg - startDeg);

  const needleDeg = mapAngle(value);
  const tip = polarToCartesian(cx, cy, r - 6, needleDeg);
  const baseL = polarToCartesian(cx, cy, 4.8, needleDeg - 90);
  const baseR = polarToCartesian(cx, cy, 4.8, needleDeg + 90);

  return (
    <div style={{ width: '100%', height: '116px', position: 'relative' }}>
      <svg viewBox="0 0 128 116" style={{ width: '100%', height: '100%', display: 'block' }}>
        <defs>
          <radialGradient id="axisDialMetal" cx="42%" cy="32%" r="68%">
            <stop offset="0%" stop-color="#353b45" />
            <stop offset="65%" stop-color="#15181d" />
            <stop offset="100%" stop-color="#090b0e" />
          </radialGradient>
        </defs>
        {/* Dark metallic dial face */}
        <circle cx={cx} cy={cy} r={r + 2} fill="#141619" stroke="#5b626e" stroke-width="1.5" />
        <circle cx={cx} cy={cy} r={r - 2} fill="url(#axisDialMetal)" />

        {/* Green normal operating arc */}
        <path
          d={describeArc(cx, cy, r - 5, mapAngle(greenMin), mapAngle(greenMax))}
          fill="none"
          stroke="#00d200"
          stroke-width="8.5"
        />

        {/* Redline tick */}
        <path
          d={describeArc(cx, cy, r - 5, mapAngle(redMin), endDeg)}
          fill="none"
          stroke="#ff2222"
          stroke-width="8.5"
        />

        {/* Outer white sweep outline */}
        <path d={describeArc(cx, cy, r - 0.8, startDeg, endDeg)} fill="none" stroke="#eef1f6" stroke-width="2" />

        {/* Scale ticks + BIG condensed numbers matching 02_split_pfd.png */}
        {ticks.map((tk, idx) => {
          const a = mapAngle(tk.val);
          const p1 = polarToCartesian(cx, cy, r - 11, a);
          const p2 = polarToCartesian(cx, cy, r - 1, a);
          const lp = polarToCartesian(cx, cy, r - 22, a);
          return (
            <g key={idx}>
              <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#ffffff" stroke-width={tk.lbl ? '2' : '1.2'} />
              {tk.lbl && (
                <text
                  x={lp.x}
                  y={lp.y + 5.5}
                  text-anchor="middle"
                  fill="#f0f3f8"
                  font-size="16.5"
                  font-weight="500"
                  font-family="'Bahnschrift SemiCondensed', 'Arial Narrow', sans-serif"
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
          stroke-width="0.9"
        />
        <circle cx={cx} cy={cy} r="5.5" fill="#2c3036" stroke="#a6adb8" stroke-width="1.3" />

        {/* Sub-text bottom left (e.g., 24% power) */}
        {subText && (
          <text
            x="16"
            y="112"
            fill="#d8dde6"
            font-size="15"
            font-weight="500"
            font-family="'Bahnschrift SemiCondensed', 'Arial Narrow', sans-serif"
          >
            {subText}
          </text>
        )}

        {/* Label + BIG condensed digital readout bottom right */}
        <text
          x="125"
          y="86"
          text-anchor="end"
          fill="#d4d9e2"
          font-size="15"
          font-weight="500"
          font-family="'Bahnschrift SemiCondensed', 'Arial Narrow', sans-serif"
        >
          {label}
        </text>
        <text
          x="126"
          y="113"
          text-anchor="end"
          fill="#ffffff"
          font-size="30"
          font-weight="500"
          font-family="'Bahnschrift SemiCondensed', 'Arial Narrow', sans-serif"
        >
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
  const ptr = clamp(pct, 3, 97);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', lineHeight: 1.02 }}>
        <span style={{ fontSize: '15.5px', fontWeight: 500, color: '#d8dde6' }}>{label}</span>
        <span style={{ fontSize: '20px', fontWeight: 500, color: '#ffffff' }}>{valueText}</span>
      </div>
      <div style={{ position: 'relative', height: '16px' }}>
        {/* Slider track */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: '6px',
            height: '8.5px',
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
        {/* Crisp white downward pointer triangle */}
        <svg
          width="15"
          height="12"
          viewBox="0 0 15 12"
          style={{ position: 'absolute', left: `calc(${ptr}% - 7.5px)`, top: 0 }}
        >
          <polygon points="7.5,11.5 0.8,0.8 14.2,0.8" fill="#ffffff" stroke="#000000" stroke-width="1.1" />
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

      {/* 4. Vertical Dual Fuel Tank Columns + Totalizer (Exact 02_split_pfd.png Scale!) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '30px 1fr 30px',
          alignItems: 'center',
          gap: '4px',
          padding: '2px 2px',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
          <span style={{ fontSize: '20px', fontWeight: 500, color: '#ffffff', lineHeight: 1 }}>
            {Math.round(e.fuelLeftGal)}
          </span>
          <div
            style={{
              width: '14px',
              height: '56px',
              background: '#1c2026',
              border: '1.2px solid #9aa1ad',
              position: 'relative',
              display: 'flex',
              alignItems: 'flex-end',
            }}
          >
            <div style={{ width: '100%', height: `${fuelLPct}%`, background: '#1ea8ff' }} />
            {[25, 50, 75].map((p) => (
              <div key={p} style={{ position: 'absolute', left: '-3px', bottom: `${p}%`, width: '4px', height: '1.2px', background: '#d4d8df' }} />
            ))}
            <div style={{ position: 'absolute', right: '-4px', bottom: 0, width: '4px', height: '8px', background: '#ff2424' }} />
            <div style={{ position: 'absolute', right: '-4px', bottom: '8px', width: '4px', height: '10px', background: '#ffbe00' }} />
          </div>
        </div>

        <div style={{ textAlign: 'center', lineHeight: 1.08 }}>
          <div style={{ fontSize: '15px', fontWeight: 500, color: '#d0d5dd' }}>FUEL</div>
          <div style={{ fontSize: '15px', fontWeight: 500, color: '#d0d5dd' }}>GAL</div>
          <div style={{ fontSize: '21px', fontWeight: 500, color: '#ffffff', marginTop: '2px' }}>{Math.round(totalFuel)}</div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
          <span style={{ fontSize: '20px', fontWeight: 500, color: '#ffffff', lineHeight: 1 }}>
            {Math.round(e.fuelRightGal)}
          </span>
          <div
            style={{
              width: '14px',
              height: '56px',
              background: '#1c2026',
              border: '1.2px solid #9aa1ad',
              position: 'relative',
              display: 'flex',
              alignItems: 'flex-end',
            }}
          >
            <div style={{ width: '100%', height: `${fuelRPct}%`, background: '#1ea8ff' }} />
            {[25, 50, 75].map((p) => (
              <div key={p} style={{ position: 'absolute', left: '-3px', bottom: `${p}%`, width: '4px', height: '1.2px', background: '#d4d8df' }} />
            ))}
            <div style={{ position: 'absolute', right: '-4px', bottom: 0, width: '4px', height: '8px', background: '#ff2424' }} />
            <div style={{ position: 'absolute', right: '-4px', bottom: '8px', width: '4px', height: '10px', background: '#ffbe00' }} />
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
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '2px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '15px', fontWeight: 500, lineHeight: 1.05 }}>
          <span style={{ color: '#d8dde6' }}>CHT °F ({maxChtIdx || 1})</span>
          <span style={{ color: '#27db27', fontWeight: 600 }}>{Math.round(maxCht)}</span>
        </div>

        <div
          style={{
            height: '60px',
            border: '1.8px solid #eef1f6',
            background: '#050608',
            display: 'flex',
            alignItems: 'flex-end',
            gap: '4px',
            padding: '5px 4px 0 8px',
            position: 'relative',
          }}
        >
          {/* Left vertical red/yellow/green CHT scale */}
          <div style={{ position: 'absolute', left: 0, top: 0, width: '4px', height: '11px', background: '#ff2424' }} />
          <div style={{ position: 'absolute', left: 0, top: '11px', width: '4px', height: '11px', background: '#ffbe00' }} />
          <div style={{ position: 'absolute', left: 0, top: '22px', bottom: 0, width: '4px', background: '#18b800' }} />

          {e.chtF.map((cht, i) => {
            const egt = e.egtF[i] ?? 0;
            const cPct = clamp(((cht - 100) / 400) * 100, 12, 100);
            const ePct = clamp(((egt - 900) / 800) * 100, 12, 100);
            return (
              <div
                key={i}
                style={{
                  flex: 1,
                  height: '100%',
                  display: 'flex',
                  alignItems: 'flex-end',
                  gap: '1.5px',
                  position: 'relative',
                }}
              >
                <div style={{ position: 'absolute', top: '4px', left: '10%', right: '10%', height: '2px', background: '#ff2424' }} />
                <div style={{ position: 'absolute', top: '14px', left: '10%', right: '10%', height: '2px', background: '#ffd000' }} />
                <div style={{ flex: 1, height: `${cPct}%`, background: '#18b800', borderTop: '2px solid #9eff8a' }} />
                <div style={{ flex: 1, height: `${ePct}%`, background: '#008fd6', borderTop: '2px solid #66ebff' }} />
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '15px', fontWeight: 500, lineHeight: 1.05 }}>
          <span style={{ color: '#d8dde6' }}>EGT °F ({maxEgtIdx || 1})</span>
          <span style={{ color: '#38d8ff', fontWeight: 600 }}>{Math.round(maxEgt)}</span>
        </div>
      </div>

      {/* 7. Bottom Electrical Readout Stack (Exact 02_split_pfd.png Scale!) */}
      <div
        style={{
          marginTop: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '2px',
          fontSize: '15.5px',
          fontWeight: 500,
          lineHeight: 1.15,
          paddingTop: '3px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#d4d8df' }}>MAIN VOLTS</span>
          <span style={{ color: '#ffffff' }}>{e.busVolts.toFixed(1)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#d4d8df' }}>ALT AMPS</span>
          <span style={{ color: '#ffffff' }}>{Math.round(e.alternatorAmps)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#d4d8df' }}>BATT AMPS</span>
          <span style={{ color: '#ffffff' }}>{Math.round(e.batteryAmps)}</span>
        </div>
      </div>
    </aside>
  );
}
