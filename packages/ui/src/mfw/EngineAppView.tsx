import { useState } from 'preact/hooks';
import type { AxisState, DisplayCommand } from '@axis/protocol';

export interface EngineAppViewProps {
  state: AxisState;
  onCommand: (cmd: DisplayCommand) => void;
  initialTab?: 'MAIN' | 'FUEL';
}

function formatEndurance(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '--:--';
  const clamped = Math.max(0, Math.round(sec));
  const hh = Math.floor(clamped / 3600);
  const mm = Math.floor((clamped % 3600) / 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Pixel-accurate Garmin AXIS Engine App (Main + Fuel tabs matching 04_eis.png & Lean_Assist_Mode).
 */
export function EngineAppView({ state, onCommand, initialTab = 'MAIN' }: EngineAppViewProps) {
  const [tab, setTab] = useState<'MAIN' | 'FUEL'>(initialTab);

  const eis = state.eis;
  const eng = state.telemetry.engine;
  const maxFuelTank = state.airframe.maxFuelPerTankGal;
  const isLean = eis.leanMode === 'LEAN';

  // Fuel flow vertical bar fraction (0..20 GPH)
  const gphMax = 20;
  const gphPct = Math.max(0, Math.min(100, (eng.fuelFlowGph / gphMax) * 100));

  // Carb temp vertical bar fraction (-10..110 °F)
  const carbPct = Math.max(0, Math.min(100, ((eis.carbTempF + 10) / 120) * 100));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      {/* Exact 04_eis.png Top Folder Tabs (Main | Fuel) — Pixel-Calibrated via 50/50 Overlay! */}
      <div style={{ display: 'flex', gap: '4px', paddingLeft: '4px', marginBottom: '-2px', zIndex: 2 }}>
        <button
          type="button"
          onClick={() => setTab('MAIN')}
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '4px',
            width: '96px',
            height: '72px',
            borderRadius: '10px 10px 0 0',
            border: tab === 'MAIN' ? '2px solid #00ffff' : '1px solid #353940',
            borderBottom: tab === 'MAIN' ? '2px solid #040507' : '1px solid #2870e8',
            background:
              tab === 'MAIN'
                ? 'linear-gradient(180deg, #1f64d6 0%, #124090 70%, #091d42 100%)'
                : 'linear-gradient(180deg, #2a2d32 0%, #17191c 100%)',
            color: tab === 'MAIN' ? '#ffffff' : '#cfd4dc',
            fontSize: '17px',
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          <svg width="28" height="24" viewBox="0 0 24 24">
            <rect x="9.5" y="3" width="5" height="18" rx="1.2" fill="currentColor" />
            <rect x="2.5" y="5" width="5.5" height="3.4" rx="0.8" fill="currentColor" />
            <rect x="2.5" y="10.2" width="5.5" height="3.4" rx="0.8" fill="currentColor" />
            <rect x="2.5" y="15.4" width="5.5" height="3.4" rx="0.8" fill="currentColor" />
            <rect x="16" y="5" width="5.5" height="3.4" rx="0.8" fill="currentColor" />
            <rect x="16" y="10.2" width="5.5" height="3.4" rx="0.8" fill="currentColor" />
            <rect x="16" y="15.4" width="5.5" height="3.4" rx="0.8" fill="currentColor" />
          </svg>
          <span>Main</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('FUEL')}
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '4px',
            width: '96px',
            height: '72px',
            borderRadius: '10px 10px 0 0',
            border: tab === 'FUEL' ? '2px solid #00ffff' : '1px solid #353940',
            borderBottom: tab === 'FUEL' ? '2px solid #040507' : '1px solid #2870e8',
            background:
              tab === 'FUEL'
                ? 'linear-gradient(180deg, #1f64d6 0%, #124090 70%, #091d42 100%)'
                : 'linear-gradient(180deg, #2a2d32 0%, #17191c 100%)',
            color: tab === 'FUEL' ? '#ffffff' : '#cfd4dc',
            fontSize: '17px',
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          <svg width="26" height="24" viewBox="0 0 24 22">
            <rect x="3" y="2" width="7.5" height="18" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.8" />
            <rect x="13.5" y="2" width="7.5" height="18" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.8" />
            <line x1="5" y1="9" x2="8.5" y2="9" stroke="currentColor" stroke-width="1.6" />
            <line x1="15.5" y1="9" x2="19" y2="9" stroke="currentColor" stroke-width="1.6" />
          </svg>
          <span>Fuel</span>
        </button>
      </div>

      {/* Exact 04_eis.png Cyan-Blue Framed Engine Body Container */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          border: '2px solid #23a8ff',
          borderRadius: '0 8px 8px 8px',
          background: '#040507',
          padding: '10px 10px 8px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          overflowY: 'auto',
        }}
      >
        {tab === 'MAIN' ? (
          <>
            {/* TOP BOX: Temperature (CHT/EGT Paired Bars + Mode: Monitor/Lean + CARB °F) */}
            <fieldset
              style={{
                border: '1.5px solid #596069',
                borderRadius: '8px',
                padding: '6px 10px 10px',
                margin: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <legend
                style={{
                  padding: '0 8px',
                  margin: '0 auto',
                  color: '#d0d5dd',
                  fontSize: '11.5px',
                  fontWeight: 600,
                }}
              >
                Temperature
              </legend>

              {/* Header Row: Mode Toggle Button + Reset + CHT/EGT Δ°F Spread */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: isLean ? '10px' : '16px',
                  padding: isLean ? '4px 6px 4px 10px' : '4px 8px 4px 44px',
                  minWidth: 0,
                }}
              >
                <button
                  type="button"
                  onClick={() =>
                    onCommand({ type: 'EIS_SET_LEAN_MODE', mode: isLean ? 'MONITOR' : 'LEAN' })
                  }
                  style={{
                    background: isLean
                      ? 'linear-gradient(180deg, #1b598a 0%, #0e3252 100%)'
                      : 'linear-gradient(180deg, #2d3138 0%, #181a1f 100%)',
                    border: isLean ? '1.5px solid #00ffff' : '1px solid #484f58',
                    borderRadius: '9px',
                    padding: '8px 18px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    minWidth: '110px',
                    height: '62px',
                  }}
                >
                  <span style={{ fontSize: '14px', color: '#cfd4dc', fontWeight: 500 }}>Mode</span>
                  <span style={{ fontSize: '21px', color: '#00ffff', fontWeight: 500, lineHeight: 1.1 }}>
                    {isLean ? 'Lean' : 'Monitor'}
                  </span>
                </button>

                {!isLean && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'auto 68px',
                      rowGap: '6px',
                      columnGap: '48px',
                      fontSize: '17px',
                      fontWeight: 500,
                      marginLeft: '12px',
                    }}
                  >
                    <span style={{ color: '#cfd4dc', fontWeight: 500 }}>CHTΔ°F</span>
                    <span style={{ color: '#27db27', textAlign: 'right' }}>{eis.chtSpreadF}</span>
                    <span style={{ color: '#cfd4dc', fontWeight: 500 }}>EGTΔ°F</span>
                    <span style={{ color: '#38ccff', textAlign: 'right' }}>{eis.egtSpreadF}</span>
                  </div>
                )}

                {isLean && (
                  <>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'auto 50px',
                        rowGap: '4px',
                        columnGap: '12px',
                        fontSize: '15px',
                        fontWeight: 500,
                        marginLeft: '4px',
                        minWidth: 0,
                      }}
                    >
                      <span style={{ color: '#cfd4dc' }}>CHT°F ({eis.hottestChtCyl})</span>
                      <span style={{ color: '#27db27', textAlign: 'right', fontWeight: 600 }}>
                        {eis.cylinders[eis.hottestChtCyl - 1]?.chtF ?? 0}
                      </span>
                      <span style={{ color: '#cfd4dc' }}>EGT°F ({eis.hottestEgtCyl})</span>
                      <span style={{ color: '#38ccff', textAlign: 'right', fontWeight: 600 }}>
                        {eis.cylinders[eis.hottestEgtCyl - 1]?.egtF ?? 0}
                      </span>
                    </div>

                    <button
                      type="button"
                      class="axis-pill-btn cyan-outline"
                      style={{
                        height: '62px',
                        minWidth: '94px',
                        padding: '0 18px',
                        fontSize: '19px',
                        fontWeight: 500,
                        marginLeft: 'auto',
                        borderRadius: '10px',
                        border: '2px solid #00ffff',
                      }}
                      onClick={() => onCommand({ type: 'EIS_RESET_LEAN' })}
                    >
                      Reset
                    </button>
                  </>
                )}
              </div>

              {/* Paired CHT / EGT Bar Graph + CARB °F Gauge */}
              <div style={{ display: 'flex', alignItems: 'stretch', gap: '8px', height: '170px' }}>
                {/* Left CHT Scale (500..100) */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    alignItems: 'flex-end',
                    width: '34px',
                    paddingTop: '2px',
                    paddingBottom: '2px',
                    fontSize: '12px',
                    color: '#d4d8e0',
                    fontWeight: 600,
                  }}
                >
                  <span style={{ color: '#cfd4dc', fontSize: '11px' }}>CHT</span>
                  <span>500</span>
                  <span style={{ marginTop: 'auto' }}>100</span>
                  <span style={{ color: isLean ? '#00ffff' : 'transparent', fontSize: '11px' }}>LEAN</span>
                </div>

                {/* CHT/EGT Framed Plot Box */}
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                  {/* Top CHT Numeric Readouts */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: `repeat(${eis.cylinders.length}, minmax(0, 1fr))`,
                      gap: eis.cylinders.length >= 6 ? '2px' : '6px',
                      paddingLeft: eis.cylinders.length >= 6 ? '6px' : '10px',
                      marginBottom: '3px',
                    }}
                  >
                    {eis.cylinders.map((c) => {
                      const isHot = c.cylIndex === eis.hottestChtCyl;
                      return (
                        <div key={c.cylIndex} style={{ textAlign: 'center', minWidth: 0 }}>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: eis.cylinders.length >= 6 ? '0 2px' : '0 6px',
                              borderRadius: '2px',
                              fontSize: eis.cylinders.length >= 6 ? '14px' : '17px',
                              fontWeight: 600,
                              background: isHot ? '#27db27' : 'transparent',
                              color: isHot ? '#000000' : '#27db27',
                            }}
                          >
                            {c.chtF}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Bar Graph Body with Left Color Strip */}
                  <div
                    style={{
                      flex: 1,
                      border: '1.5px solid #d4d8e0',
                      position: 'relative',
                      display: 'flex',
                      background: '#020305',
                    }}
                  >
                    {/* Left Vertical CHT Green/Yellow/Red Band */}
                    <div style={{ width: '5px', display: 'flex', flexDirection: 'column' }}>
                      <div style={{ flex: '0 0 12%', background: '#ff2b2b' }} />
                      <div style={{ flex: '0 0 18%', background: '#ffd000' }} />
                      <div style={{ flex: 1, background: '#23c423' }} />
                    </div>

                    {/* Cylinder Bar Pairs */}
                    <div
                      style={{
                        flex: 1,
                        display: 'grid',
                        gridTemplateColumns: `repeat(${eis.cylinders.length}, 1fr)`,
                        gap: '8px',
                        padding: '4px 10px 2px',
                        alignItems: 'end',
                      }}
                    >
                      {eis.cylinders.map((c) => {
                        const chtPct = Math.max(4, Math.min(100, ((c.chtF - 100) / 400) * 100));
                        const egtPct = Math.max(4, Math.min(100, ((c.egtF - 1000) / 800) * 100));
                        const peakDeltaPct =
                          isLean && c.peaked && c.deltaFromPeakF !== null && c.deltaFromPeakF < 0
                            ? Math.min(100 - egtPct, (Math.abs(c.deltaFromPeakF) / 800) * 100)
                            : 0;
                        const isFirst = isLean && eis.firstPeakCyl === c.cylIndex;
                        const isLast = isLean && eis.lastPeakCyl === c.cylIndex && !isFirst;

                        return (
                          <div
                            key={c.cylIndex}
                            style={{
                              height: '100%',
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'flex-end',
                              position: 'relative',
                            }}
                          >
                            {/* Individual per-cylinder Redline & Yellow Caution Ticks (Exact 04_eis.png!) */}
                            <div
                              style={{
                                position: 'absolute',
                                top: '10%',
                                left: '16%',
                                right: '16%',
                                height: '2.5px',
                                background: '#ff2b2b',
                              }}
                            />
                            <div
                              style={{
                                position: 'absolute',
                                top: '28%',
                                left: '16%',
                                right: '16%',
                                height: '2.5px',
                                background: '#ffd000',
                              }}
                            />

                            {/* CHT (Green) + EGT (Cyan) Paired Bars + Lean Assist Hollow Peak-Delta Cap */}
                            <div
                              style={{
                                height: '100%',
                                display: 'flex',
                                alignItems: 'flex-end',
                                justifyContent: 'center',
                                gap: '3px',
                              }}
                            >
                              <div
                                style={{
                                  width: '44%',
                                  height: `${chtPct}%`,
                                  background:
                                    c.chtF > 460
                                      ? '#ff2b2b'
                                      : c.chtF > 420
                                        ? '#ffd000'
                                        : 'linear-gradient(180deg, #52f032 0%, #1a9c1a 100%)',
                                  borderTop: '2px solid #c2ff9e',
                                }}
                              />
                              <div
                                style={{
                                  width: '32%',
                                  height: '100%',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  justifyContent: 'flex-end',
                                }}
                              >
                                {peakDeltaPct > 1 && (
                                  <div
                                    style={{
                                      width: '100%',
                                      height: `${peakDeltaPct}%`,
                                      border: '1.8px solid #00ffff',
                                      borderBottom: 'none',
                                      boxSizing: 'border-box',
                                    }}
                                  />
                                )}
                                <div
                                  style={{
                                    width: '100%',
                                    height: `${egtPct}%`,
                                    background: c.peaked
                                      ? 'linear-gradient(180deg, #ffffff 0%, #30b8ff 40%, #0d699e 100%)'
                                      : 'linear-gradient(180deg, #4cd8ff 0%, #1078b5 100%)',
                                    borderTop: c.peaked ? '2.5px solid #ffffff' : '2px solid #a8f0ff',
                                  }}
                                />
                              </div>
                            </div>

                            {/* Cylinder Number or First/Last Lean Assist label overlaid at bottom center (Exact Lean_Assist_Mode!) */}
                            <span
                              style={{
                                position: 'absolute',
                                bottom: '2px',
                                left: '50%',
                                transform: 'translateX(-50%)',
                                fontSize: isFirst || isLast ? '14px' : '15px',
                                fontWeight: 600,
                                color: '#ffffff',
                                textShadow: '0 1px 3px #000, 0 0 4px #000',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {isFirst ? 'First' : isLast ? 'Last' : c.cylIndex}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Bottom EGT (or Lean ΔEGT) Numeric Readouts */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: `repeat(${eis.cylinders.length}, minmax(0, 1fr))`,
                      gap: eis.cylinders.length >= 6 ? '2px' : '6px',
                      paddingLeft: eis.cylinders.length >= 6 ? '6px' : '10px',
                      marginTop: '3px',
                    }}
                  >
                    {eis.cylinders.map((c) => {
                      const isHot = c.cylIndex === eis.hottestEgtCyl;
                      const isFirst = isLean && eis.firstPeakCyl === c.cylIndex;
                      const isLast = isLean && eis.lastPeakCyl === c.cylIndex && !isFirst;
                      const showDelta = isLean && c.deltaFromPeakF !== null;
                      return (
                        <div key={c.cylIndex} style={{ textAlign: 'center', minWidth: 0 }}>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: eis.cylinders.length >= 6 ? '0 2px' : '0 5px',
                              borderRadius: '2px',
                              fontSize: eis.cylinders.length >= 6 ? '13px' : '15.5px',
                              fontWeight: 600,
                              border: isLast && showDelta ? '1.5px solid #00ffff' : '1.5px solid transparent',
                              background: showDelta
                                ? isFirst
                                  ? '#00ffff'
                                  : 'transparent'
                                : isHot
                                  ? '#38ccff'
                                  : 'transparent',
                              color:
                                (showDelta && isFirst) || (!showDelta && isHot)
                                  ? '#000000'
                                  : showDelta
                                    ? '#00ffff'
                                    : '#38ccff',
                            }}
                          >
                            {showDelta ? `${c.deltaFromPeakF! >= 0 ? '+' : ''}${c.deltaFromPeakF}` : c.egtF}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Right EGT Scale (1800..1000) */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    width: '34px',
                    paddingTop: '2px',
                    paddingBottom: '2px',
                    fontSize: '12px',
                    color: '#d4d8e0',
                    fontWeight: 600,
                  }}
                >
                  <span style={{ color: '#cfd4dc', fontSize: '11px' }}>°F</span>
                  <span>1800</span>
                  <span style={{ marginTop: 'auto' }}>1000</span>
                  <span style={{ color: isLean ? '#00ffff' : '#cfd4dc', fontSize: '11px' }}>
                    {isLean ? 'ΔEGT' : 'EGT'}
                  </span>
                </div>

                {/* CARB °F Vertical Gauge (Exact 04_eis.png right edge!) */}
                <div
                  style={{
                    width: '44px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingTop: '2px',
                    paddingBottom: '12px',
                  }}
                >
                  <span style={{ fontSize: '9.5px', color: '#cfd4dc', fontWeight: 600 }}>CARB °F</span>
                  <span style={{ fontSize: '13px', color: '#ffffff', fontWeight: 700 }}>{eis.carbTempF}</span>
                  <div
                    style={{
                      flex: 1,
                      width: '12px',
                      marginTop: '4px',
                      borderRight: '1.5px solid #cfd4dc',
                      borderTop: '1.5px solid #cfd4dc',
                      borderBottom: '1.5px solid #cfd4dc',
                      position: 'relative',
                    }}
                  >
                    {/* Yellow carb-ice band (15°F..45°F) */}
                    <div
                      style={{
                        position: 'absolute',
                        bottom: '22%',
                        height: '26%',
                        right: '1px',
                        width: '5px',
                        background: '#ffd000',
                      }}
                    />
                    {/* White pointer triangle */}
                    <div
                      style={{
                        position: 'absolute',
                        bottom: `${carbPct}%`,
                        left: '-5px',
                        transform: 'translateY(50%)',
                        width: 0,
                        height: 0,
                        borderTop: '5px solid transparent',
                        borderBottom: '5px solid transparent',
                        borderLeft: '8px solid #ffffff',
                      }}
                    />
                  </div>
                </div>
              </div>
            </fieldset>

            {/* BOTTOM BOX: Vertical FUEL GPH Gauge (Exact 04_eis.png!) */}
            <div
              style={{
                flex: 1,
                minHeight: '115px',
                border: '1.5px solid #596069',
                borderRadius: '8px',
                padding: '8px 12px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px',
              }}
            >
              <div style={{ fontSize: '11px', color: '#cfd4dc', fontWeight: 600 }}>FUEL GPH</div>
              <div style={{ fontSize: '15px', color: '#ffffff', fontWeight: 700 }}>
                {eng.fuelFlowGph.toFixed(1)}
              </div>

              <div style={{ display: 'flex', alignItems: 'stretch', height: '104px', gap: '8px', marginTop: '2px' }}>
                <div style={{ position: 'relative', width: '10px' }}>
                  {/* Vertical Green Bar + Red top tick */}
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background: 'linear-gradient(180deg, #ff2b2b 0%, #ff2b2b 10%, #27db27 10%, #27db27 100%)',
                      borderRadius: '1px',
                    }}
                  />
                  {/* White pointer triangle */}
                  <div
                    style={{
                      position: 'absolute',
                      bottom: `${gphPct}%`,
                      left: '-8px',
                      transform: 'translateY(50%)',
                      width: 0,
                      height: 0,
                      borderTop: '5px solid transparent',
                      borderBottom: '5px solid transparent',
                      borderLeft: '8px solid #ffffff',
                    }}
                  />
                </div>
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    fontSize: '10px',
                    color: '#d4d8e0',
                    fontWeight: 600,
                  }}
                >
                  <span>20</span>
                  <span>15</span>
                  <span>10</span>
                  <span>5</span>
                  <span>0</span>
                </div>
              </div>
            </div>
          </>
        ) : (
          /* FUEL COMPUTER TAB (Totalizer, Endurance, Range, GAL at Dest + Reserve Warning & Tank Imbalance!) */
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
            {/* Dual Tank Graphical Gauges with Tank Imbalance Warning */}
            <div class="axis-card" style={{ display: 'flex', justifyContent: 'space-around', alignItems: 'center', padding: '10px' }}>
              {[
                { label: 'LEFT TANK', gal: eng.fuelLeftGal },
                { label: 'RIGHT TANK', gal: eng.fuelRightGal },
              ].map((tk) => {
                const pct = Math.max(0, Math.min(100, (tk.gal / maxFuelTank) * 100));
                return (
                  <div key={tk.label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                    <span style={{ fontSize: '10.5px', color: 'var(--axis-muted)', fontWeight: 700 }}>{tk.label}</span>
                    <span style={{ fontSize: '16px', fontWeight: 800, color: '#ffffff' }}>
                      {tk.gal.toFixed(1)} <span style={{ fontSize: '11px', color: 'var(--axis-muted)' }}>GAL</span>
                    </span>
                    <div
                      style={{
                        width: '30px',
                        height: '66px',
                        border: '1.5px solid #c4cad4',
                        background: '#050608',
                        position: 'relative',
                        display: 'flex',
                        alignItems: 'flex-end',
                      }}
                    >
                      <div
                        style={{
                          width: '100%',
                          height: `${pct}%`,
                          background:
                            tk.gal < 4
                              ? 'linear-gradient(90deg, #a81010 0%, #ff3b30 55%, #a81010 100%)'
                              : tk.gal < 8
                                ? 'linear-gradient(90deg, #b88c00 0%, #ffd000 55%, #b88c00 100%)'
                                : 'linear-gradient(90deg, #0b5a96 0%, #38b8ff 55%, #0b5a96 100%)',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
              {Math.abs(eng.fuelLeftGal - eng.fuelRightGal) >= 4 && (
                <div
                  style={{
                    padding: '4px 8px',
                    borderRadius: '5px',
                    background: 'rgba(255, 190, 0, 0.16)',
                    border: '1.5px solid #ffbe00',
                    color: '#ffbe00',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    textAlign: 'center',
                  }}
                >
                  FUEL IMBAL
                  <div style={{ fontSize: '10.5px', color: '#ffffff' }}>
                    Δ{Math.abs(eng.fuelLeftGal - eng.fuelRightGal).toFixed(1)} GAL
                  </div>
                </div>
              )}
            </div>

            {/* Fuel Computer Readouts Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div class="axis-card" style={{ padding: '8px 10px' }}>
                <div style={{ fontSize: '10.5px', color: 'var(--axis-muted)' }}>GAL REMAINING</div>
                <div style={{ fontSize: '20px', fontWeight: 800, color: '#00ffff' }}>
                  {eis.fuel.fuelRemainingGal.toFixed(1)}
                </div>
              </div>
              <div class="axis-card" style={{ padding: '8px 10px' }}>
                <div style={{ fontSize: '10.5px', color: 'var(--axis-muted)' }}>GAL USED</div>
                <div style={{ fontSize: '20px', fontWeight: 800, color: '#ffffff' }}>
                  {eis.fuel.fuelUsedGal.toFixed(1)}
                </div>
              </div>
              <div class="axis-card" style={{ padding: '8px 10px' }}>
                <div style={{ fontSize: '10.5px', color: 'var(--axis-muted)' }}>ENDURANCE / RANGE</div>
                <div style={{ fontSize: '16px', fontWeight: 800, color: '#ffffff' }}>
                  {formatEndurance(eis.fuel.enduranceSec)}{' '}
                  <span style={{ color: 'var(--axis-cyan)', fontSize: '13px' }}>
                    · {eis.fuel.rangeNm !== null ? `${eis.fuel.rangeNm}NM` : '---NM'}
                  </span>
                </div>
              </div>
              <div class="axis-card" style={{ padding: '8px 10px' }}>
                <div style={{ fontSize: '10.5px', color: 'var(--axis-muted)' }}>GAL AT DEST / ECON</div>
                <div
                  style={{
                    fontSize: '16px',
                    fontWeight: 800,
                    color:
                      eis.fuel.galAtDest === null
                        ? '#ffffff'
                        : eis.fuel.galAtDest < 0
                          ? '#ff3b30'
                          : eis.fuel.galAtDest < Math.max(5.5, eng.fuelFlowGph * 0.75)
                            ? '#ffbe00'
                            : '#24e05a',
                  }}
                >
                  {eis.fuel.galAtDest !== null ? `${eis.fuel.galAtDest.toFixed(1)}` : '--.-'}{' '}
                  <span style={{ color: 'var(--axis-muted)', fontSize: '12px' }}>
                    · {eis.fuel.economyNmPerGal !== null ? `${eis.fuel.economyNmPerGal} NM/G` : '--'}
                  </span>
                </div>
              </div>
            </div>

            {/* Fuel Quantity Adjustment Controls */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
              <button
                type="button"
                class="axis-pill-btn cyan-outline"
                onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'FULL' })}
              >
                Full
              </button>
              <button
                type="button"
                class="axis-pill-btn"
                onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'TABS' })}
              >
                Tabs
              </button>
              <button
                type="button"
                class="axis-pill-btn"
                onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'SYNC' })}
              >
                Sync Sim
              </button>
              <button
                type="button"
                class="axis-pill-btn"
                onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'RESET_USED' })}
              >
                Rst Used
              </button>
              <button
                type="button"
                class="axis-pill-btn"
                onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'DELTA', deltaGal: -5 })}
              >
                −5 GAL
              </button>
              <button
                type="button"
                class="axis-pill-btn"
                onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'DELTA', deltaGal: -1 })}
              >
                −1 GAL
              </button>
              <button
                type="button"
                class="axis-pill-btn"
                onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'DELTA', deltaGal: 1 })}
              >
                +1 GAL
              </button>
              <button
                type="button"
                class="axis-pill-btn"
                onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'DELTA', deltaGal: 5 })}
              >
                +5 GAL
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
