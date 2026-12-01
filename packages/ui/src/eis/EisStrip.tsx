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
  compact?: boolean;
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
  compact = false,
}: CircularDialProps) {
  const cx = 63;
  const cy = 54;
  const r = 49;
  // Garmin AXIS EIS dials sweep from -142° (bottom-left) clockwise to +88° (right)
  const startDeg = -142;
  const endDeg = 88;
  const mapAngle = (v: number) => startDeg + clamp((v - min) / (max - min), 0, 1) * (endDeg - startDeg);

  const needleDeg = mapAngle(value);
  const tip = polarToCartesian(cx, cy, r - 6, needleDeg);
  const baseL = polarToCartesian(cx, cy, 4.2, needleDeg - 90);
  const baseR = polarToCartesian(cx, cy, 4.2, needleDeg + 90);

  return (
    <div style={{ width: '100%', height: compact ? '88px' : '108px', position: 'relative' }}>
      <svg viewBox="0 0 128 108" style={{ width: '100%', height: '100%', display: 'block' }}>
        <defs>
          <radialGradient id="axisDialMetal" cx="40%" cy="32%" r="72%">
            <stop offset="0%" stop-color="#3a404a" />
            <stop offset="62%" stop-color="#171a20" />
            <stop offset="100%" stop-color="#07080a" />
          </radialGradient>
        </defs>
        {/* Dark metallic dial face (only subtle rim, no heavy white full-circle border) */}
        <circle cx={cx} cy={cy} r={r} fill="url(#axisDialMetal)" />

        {/* Subtle dark track along active sweep */}
        <path
          d={describeArc(cx, cy, r - 4.5, startDeg, endDeg)}
          fill="none"
          stroke="#2c3138"
          stroke-width="7.5"
        />

        {/* Green normal operating arc */}
        <path
          d={describeArc(cx, cy, r - 4.5, mapAngle(greenMin), mapAngle(greenMax))}
          fill="none"
          stroke="#00d400"
          stroke-width="7.5"
        />

        {/* Redline arc */}
        <path
          d={describeArc(cx, cy, r - 4.5, mapAngle(redMin), endDeg)}
          fill="none"
          stroke="#ff2424"
          stroke-width="7.5"
        />

        {/* Crisp white outer sweep outline (startDeg -> endDeg only, exact Trainer!) */}
        <path d={describeArc(cx, cy, r - 0.5, startDeg, endDeg)} fill="none" stroke="#e4e8ef" stroke-width="1.6" />

        {/* Scale ticks + condensed numbers matching 11_map.png */}
        {ticks.map((tk, idx) => {
          const a = mapAngle(tk.val);
          const p1 = polarToCartesian(cx, cy, r - 10.5, a);
          const p2 = polarToCartesian(cx, cy, r - 0.8, a);
          const lp = polarToCartesian(cx, cy, r - 20.5, a);
          return (
            <g key={idx}>
              <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#ffffff" stroke-width={tk.lbl ? '1.7' : '1.1'} />
              {tk.lbl && (
                <text
                  x={lp.x}
                  y={lp.y + 5}
                  text-anchor="middle"
                  fill="#eef1f6"
                  font-size="15"
                  font-weight="500"
                  font-family="'Bahnschrift SemiCondensed', 'Arial Narrow', sans-serif"
                >
                  {tk.lbl}
                </text>
              )}
            </g>
          );
        })}

        {/* Crisp white pointer needle + solid shaded hub */}
        <polygon
          points={`${tip.x.toFixed(1)},${tip.y.toFixed(1)} ${baseL.x.toFixed(1)},${baseL.y.toFixed(1)} ${baseR.x.toFixed(1)},${baseR.y.toFixed(1)}`}
          fill="#ffffff"
          stroke="#000000"
          stroke-width="0.9"
        />
        <circle cx={cx} cy={cy} r="4.8" fill="#5e6570" stroke="#181a1f" stroke-width="1.2" />

        {/* Sub-text bottom left (e.g., 17% power) */}
        {subText && (
          <text
            x="16"
            y="103"
            fill="#d8dde6"
            font-size="14"
            font-weight="500"
            font-family="'Bahnschrift SemiCondensed', 'Arial Narrow', sans-serif"
          >
            {subText}
          </text>
        )}

        {/* Label + crisp condensed digital readout nestled in bottom-right arc cutout */}
        <text
          x="124"
          y="78"
          text-anchor="end"
          fill="#cfd5de"
          font-size="13.5"
          font-weight="500"
          font-family="'Bahnschrift SemiCondensed', 'Arial Narrow', sans-serif"
        >
          {label}
        </text>
        <text
          x="125"
          y="104"
          text-anchor="end"
          fill="#ffffff"
          font-size="27"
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
  whiteStartPct?: number;
  whiteEndPct?: number;
  yellowStartPct?: number;
  yellowEndPct?: number;
  redStartPct?: number;
  lowRedEndPct?: number;
}

function HorizontalSliderGauge({
  label,
  valueText,
  pct,
  greenStartPct,
  greenEndPct,
  whiteStartPct = 0,
  whiteEndPct = 0,
  yellowStartPct = 0,
  yellowEndPct = 0,
  redStartPct = 92,
  lowRedEndPct = 0,
}: HorizontalSliderProps) {
  const ptr = clamp(pct, 3, 97);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', lineHeight: 1.02 }}>
        <span style={{ fontSize: '14px', fontWeight: 500, color: '#cfd5de' }}>{label}</span>
        <span style={{ fontSize: '18px', fontWeight: 500, color: '#ffffff' }}>{valueText}</span>
      </div>
      <div style={{ position: 'relative', height: '14px' }}>
        {/* Sleek Trainer-exact horizontal slider track with crisp white end-caps */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: '5px',
            height: '7.5px',
            background: '#2a2e35',
            borderLeft: '1.5px solid #cfd5de',
            borderRight: '1.5px solid #cfd5de',
            overflow: 'hidden',
          }}
        >
          {lowRedEndPct > 0 && (
            <div style={{ position: 'absolute', left: 0, width: `${lowRedEndPct}%`, height: '100%', background: '#ff2424' }} />
          )}
          {whiteEndPct > whiteStartPct && (
            <div
              style={{
                position: 'absolute',
                left: `${whiteStartPct}%`,
                width: `${whiteEndPct - whiteStartPct}%`,
                height: '100%',
                background: '#d8dde6',
              }}
            />
          )}
          <div
            style={{
              position: 'absolute',
              left: `${greenStartPct}%`,
              width: `${Math.max(0, greenEndPct - greenStartPct)}%`,
              height: '100%',
              background: 'linear-gradient(180deg, #32e832 0%, #00b200 100%)',
            }}
          />
          {yellowEndPct > yellowStartPct && (
            <div
              style={{
                position: 'absolute',
                left: `${yellowStartPct}%`,
                width: `${yellowEndPct - yellowStartPct}%`,
                height: '100%',
                background: '#ffd000',
              }}
            />
          )}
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
          width="14"
          height="11"
          viewBox="0 0 14 11"
          style={{ position: 'absolute', left: `calc(${ptr}% - 7px)`, top: 0 }}
        >
          <polygon points="7,10.5 0.8,0.8 13.2,0.8" fill="#ffffff" stroke="#000000" stroke-width="1.2" />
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
  const isDualDial = Boolean(a.hasManifoldPressure && e.manifoldPressureInHg !== null);
  const estPctPower = Math.round(clamp(((e.manifoldPressureInHg ?? 20) / 30) * (e.rpm / a.rpmRedline) * 100, 0, 100));
  const fuelBarH = isDualDial ? '42px' : '52px';
  const chtBoxH = isDualDial ? '44px' : '58px';

  return (
    <aside
      class="axis-eis-strip"
      style={isDualDial ? { gap: '2px', padding: '2px 4px 4px' } : undefined}
      aria-label="Garmin AXIS Engine Indication System"
    >
      {/* 1. Circular MAN IN Gauge (shown for constant-speed CT182T) */}
      {isDualDial && e.manifoldPressureInHg !== null && (
        <CircularGauge
          compact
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
        compact={isDualDial}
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

      {/* 3. FUEL GPH Slider (+ FUEL PSI for constant-speed / fuel-injected C182T matching 11_map.png!) */}
      <HorizontalSliderGauge
        label="FUEL GPH"
        valueText={e.fuelFlowGph.toFixed(1)}
        pct={(e.fuelFlowGph / (a.id === 'c182t_g1000' ? 20 : 15)) * 100}
        greenStartPct={5}
        greenEndPct={88}
        redStartPct={95}
      />
      {isDualDial && (
        <HorizontalSliderGauge
          label="FUEL PSI"
          valueText={String(Math.round(Math.max(0, e.fuelFlowGph * 1.4)))}
          pct={clamp(((e.fuelFlowGph * 1.4) / 26) * 100, 4, 96)}
          lowRedEndPct={12}
          greenStartPct={12}
          greenEndPct={85}
          redStartPct={85}
        />
      )}

      {/* 4. Vertical Dual Fuel Tank Columns + Totalizer (Exact 11_map.png Scale!) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '34px 1fr 34px',
          alignItems: 'center',
          gap: '2px',
          padding: '2px 2px',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
          <span style={{ fontSize: '18.5px', fontWeight: 500, color: '#ffffff', lineHeight: 1 }}>
            {Math.round(e.fuelLeftGal)}
          </span>
          <div
            style={{
              width: '17px',
              height: fuelBarH,
              background: '#14171c',
              borderLeft: '1.4px solid #cfd5de',
              borderBottom: '1.4px solid #cfd5de',
              borderTop: '1px solid #4d5460',
              borderRight: '1px solid #4d5460',
              position: 'relative',
              display: 'flex',
              alignItems: 'flex-end',
            }}
          >
            <div
              style={{
                width: '100%',
                height: `${fuelLPct}%`,
                background: 'linear-gradient(90deg, #3ac4ff 0%, #1288d8 100%)',
                borderTop: '1.5px solid #96ebff',
              }}
            />
            {[25, 50, 75].map((p) => (
              <div key={p} style={{ position: 'absolute', left: '-3px', bottom: `${p}%`, width: '5px', height: '1.2px', background: '#e0e5ed' }} />
            ))}
            <div style={{ position: 'absolute', right: '-4px', bottom: 0, width: '4px', height: '7px', background: '#ff2424' }} />
            <div style={{ position: 'absolute', right: '-4px', bottom: '7px', width: '4px', height: '9px', background: '#ffd000' }} />
          </div>
        </div>

        <div style={{ textAlign: 'center', lineHeight: 1.05 }}>
          <div style={{ fontSize: '14px', fontWeight: 500, color: '#cfd5de' }}>FUEL</div>
          <div style={{ fontSize: '14px', fontWeight: 500, color: '#cfd5de' }}>GAL</div>
          <div style={{ fontSize: '19px', fontWeight: 500, color: '#ffffff', marginTop: '2px' }}>{Math.round(totalFuel)}</div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
          <span style={{ fontSize: '18.5px', fontWeight: 500, color: '#ffffff', lineHeight: 1 }}>
            {Math.round(e.fuelRightGal)}
          </span>
          <div
            style={{
              width: '17px',
              height: fuelBarH,
              background: '#14171c',
              borderLeft: '1.4px solid #cfd5de',
              borderBottom: '1.4px solid #cfd5de',
              borderTop: '1px solid #4d5460',
              borderRight: '1px solid #4d5460',
              position: 'relative',
              display: 'flex',
              alignItems: 'flex-end',
            }}
          >
            <div
              style={{
                width: '100%',
                height: `${fuelRPct}%`,
                background: 'linear-gradient(90deg, #3ac4ff 0%, #1288d8 100%)',
                borderTop: '1.5px solid #96ebff',
              }}
            />
            {[25, 50, 75].map((p) => (
              <div key={p} style={{ position: 'absolute', left: '-3px', bottom: `${p}%`, width: '5px', height: '1.2px', background: '#e0e5ed' }} />
            ))}
            <div style={{ position: 'absolute', right: '-4px', bottom: 0, width: '4px', height: '7px', background: '#ff2424' }} />
            <div style={{ position: 'absolute', right: '-4px', bottom: '7px', width: '4px', height: '9px', background: '#ffd000' }} />
          </div>
        </div>
      </div>

      {/* 5. OIL PSI & OIL °F Sliders */}
      <HorizontalSliderGauge
        label="OIL PSI"
        valueText={String(Math.round(e.oilPressPsi))}
        pct={(e.oilPressPsi / 115) * 100}
        lowRedEndPct={16}
        whiteStartPct={16}
        whiteEndPct={42}
        greenStartPct={42}
        greenEndPct={78}
        yellowStartPct={78}
        yellowEndPct={91}
        redStartPct={91}
      />

      <HorizontalSliderGauge
        label="OIL °F"
        valueText={String(Math.round(e.oilTempF))}
        pct={((e.oilTempF - 60) / 200) * 100}
        greenStartPct={20}
        greenEndPct={82}
        yellowStartPct={82}
        yellowEndPct={92}
        redStartPct={92}
      />

      {/* 6. Inline Mini CHT (Green) + EGT (Cyan) Cylinder Bar Chart */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '2px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14.5px', fontWeight: 500, lineHeight: 1.05 }}>
          <span style={{ color: '#cfd5de' }}>CHT °F ({maxChtIdx || 1})</span>
          <span style={{ color: '#27db27', fontWeight: 600 }}>{Math.round(maxCht)}</span>
        </div>

        <div
          style={{
            height: chtBoxH,
            border: '1.8px solid #eef1f6',
            background: '#040507',
            display: 'flex',
            alignItems: 'flex-end',
            gap: '4px',
            padding: '5px 4px 0 8px',
            position: 'relative',
          }}
        >
          {/* Left vertical red/yellow/green CHT scale */}
          <div style={{ position: 'absolute', left: 0, top: 0, width: '5px', height: '10px', background: '#ff2424' }} />
          <div style={{ position: 'absolute', left: 0, top: '10px', width: '5px', height: '11px', background: '#ffd000' }} />
          <div style={{ position: 'absolute', left: 0, top: '21px', bottom: 0, width: '5px', background: '#1cc81c' }} />

          {e.chtF.map((cht, i) => {
            const egt = e.egtF[i] ?? 0;
            const cPct = clamp(((cht - 100) / 400) * 100, 14, 100);
            const ePct = clamp(((egt - 500) / 1250) * 100, 14, 100);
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
                <div style={{ position: 'absolute', top: '4px', left: '4%', right: '4%', height: '2px', background: '#ff2424' }} />
                <div style={{ position: 'absolute', top: '14px', left: '4%', right: '4%', height: '2px', background: '#ffd000' }} />
                <div
                  style={{
                    flex: 1,
                    height: `${cPct}%`,
                    background: 'linear-gradient(180deg, #48e838 0%, #107814 100%)',
                    borderTop: '2px solid #a8ff98',
                  }}
                />
                <div
                  style={{
                    flex: 0.85,
                    height: `${ePct}%`,
                    background: 'linear-gradient(180deg, #3ac8ff 0%, #0a588c 100%)',
                    borderTop: '2px solid #88f0ff',
                  }}
                />
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14.5px', fontWeight: 500, lineHeight: 1.05 }}>
          <span style={{ color: '#cfd5de' }}>EGT °F ({maxEgtIdx || 1})</span>
          <span style={{ color: '#38b8ff', fontWeight: 600 }}>{Math.round(maxEgt)}</span>
        </div>
      </div>

      {/* 7. Bottom Electrical Readout Stack (Dual-Bus Main + Ess Volts matching C172S G1000 & Trainer 11_map.png!) */}
      <div
        style={{
          marginTop: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '2px',
          fontSize: '14.5px',
          fontWeight: 500,
          lineHeight: 1.15,
          paddingTop: '2px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#cfd5de' }}>MAIN VOLTS</span>
          <span style={{ color: '#ffffff' }}>{e.busVolts.toFixed(1)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#cfd5de' }}>ESS VOLTS</span>
          <span style={{ color: '#ffffff' }}>{(e.busVolts > 1 ? Math.max(0, e.busVolts - 0.1) : 0).toFixed(1)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#cfd5de' }}>ALT AMPS</span>
          <span style={{ color: '#ffffff' }}>{Math.round(e.alternatorAmps)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#cfd5de' }}>BATT AMPS</span>
          <span style={{ color: '#ffffff' }}>{Math.round(e.batteryAmps)}</span>
        </div>
      </div>
    </aside>
  );
}
