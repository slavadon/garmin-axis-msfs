import { useState } from 'preact/hooks';
import type { AxisState, DisplayCommand } from '@axis/protocol';
import type { WorldSnapshot } from '../world/worldDataStore.js';
import { MovingMap } from './MovingMap.js';

export interface EngineAppViewProps {
  state: AxisState;
  world?: WorldSnapshot;
  onCommand: (cmd: DisplayCommand) => void;
  initialTab?: 'MAIN' | 'FUEL';
  externalMenuOpen?: boolean;
  onExternalMenuClose?: () => void;
}

function formatEndurance(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '--:--';
  const clamped = Math.max(0, Math.round(sec));
  const hh = Math.floor(clamped / 3600);
  const mm = Math.floor((clamped % 3600) / 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Pixel-accurate Garmin AXIS Engine App (Main + Fuel tabs + Mode picker + EIS Menu matching
 * 04_eis.png, 099_app_engine__mode.png, 100_app_engine__fuel_tab.png & 101_app_engine__menu.png).
 */
export function EngineAppView({
  state,
  world,
  onCommand,
  initialTab = 'MAIN',
  externalMenuOpen = false,
  onExternalMenuClose,
}: EngineAppViewProps) {
  const [tab, setTab] = useState<'MAIN' | 'FUEL'>(initialTab);
  const [modePickerOpen, setModePickerOpen] = useState(false);
  const [normalizeBase, setNormalizeBase] = useState<Array<{ chtF: number; egtF: number }> | null>(null);
  const [fuelAddOpen, setFuelAddOpen] = useState(false);
  const [fuelFlowCalPct, setFuelFlowCalPct] = useState<number>(() => {
    try {
      const v = Number(window.localStorage?.getItem('axis_ff_cal_pct'));
      return Number.isFinite(v) ? Math.max(-15, Math.min(15, v)) : 0;
    } catch {
      return 0;
    }
  });
  const [calModalOpen, setCalModalOpen] = useState(false);
  const [localMenuOpen, setLocalMenuOpen] = useState(false);

  const menuOpen = localMenuOpen || externalMenuOpen;
  const closeMenu = () => {
    setLocalMenuOpen(false);
    onExternalMenuClose?.();
  };

  const eis = state.eis;
  const eng = state.telemetry.engine;
  const maxFuelTank = state.airframe.maxFuelPerTankGal;
  const isNormalize = normalizeBase !== null;
  const isLean = !isNormalize && eis.leanMode === 'LEAN';
  const calFactor = 1 + fuelFlowCalPct / 100;
  const calGph = eng.fuelFlowGph * calFactor;

  const saveCalPct = (next: number) => {
    const clamped = Math.max(-15, Math.min(15, Math.round(next)));
    setFuelFlowCalPct(clamped);
    try {
      window.localStorage?.setItem('axis_ff_cal_pct', String(clamped));
    } catch {
      // ignore storage errors
    }
  };

  // Fuel flow vertical bar fraction (0..20 GPH)
  const gphMax = 20;
  const gphPct = Math.max(0, Math.min(100, (calGph / gphMax) * 100));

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
                  onClick={() => setModePickerOpen(true)}
                  style={{
                    background: isLean || isNormalize
                      ? 'linear-gradient(180deg, #1b598a 0%, #0e3252 100%)'
                      : 'linear-gradient(180deg, #2d3138 0%, #181a1f 100%)',
                    border: isLean || isNormalize ? '1.5px solid #00ffff' : '1px solid #484f58',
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
                  <span style={{ fontSize: '20px', color: '#00ffff', fontWeight: 500, lineHeight: 1.1 }}>
                    {isNormalize ? 'Normalize' : isLean ? 'Lean' : 'Monitor'}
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
                        const base = normalizeBase?.[c.cylIndex - 1];
                        const chtPct = base
                          ? Math.max(8, Math.min(92, 50 + ((c.chtF - base.chtF) / 100) * 40))
                          : Math.max(4, Math.min(100, ((c.chtF - 100) / 400) * 100));
                        const egtPct = base
                          ? Math.max(8, Math.min(92, 50 + ((c.egtF - base.egtF) / 200) * 40))
                          : Math.max(4, Math.min(100, ((c.egtF - 1000) / 800) * 100));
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
                                      ? 'linear-gradient(180deg, #ffffff 0%, #2aa6e8 40%, #0d6296 100%)'
                                      : 'linear-gradient(180deg, #2caae8 0%, #106a9e 100%)',
                                    borderTop: c.peaked ? '2.5px solid #ffffff' : '2px solid #7cd0f8',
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
          /* EXACT 100_app_engine__fuel_tab.png SPLIT FUEL TAB: Left Fuel Computer + Tank Gauges | Right Live Fuel Range Map! */
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, minHeight: 0 }}>
            <div style={{ display: 'grid', gridTemplateColumns: world ? 'minmax(0, 0.92fr) minmax(0, 1.08fr)' : '1fr', gap: '10px', flex: 1, minHeight: 0 }}>
              {/* Left Column: Fuel Used, Fuel Remaining | Add, GPH, Endurance, Range, Economy, Twin Tank Gauges */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', minHeight: 0, justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <button
                    type="button"
                    class="axis-card"
                    style={{ padding: '7px 10px', textAlign: 'center', cursor: 'pointer', background: 'linear-gradient(180deg, #272b31 0%, #15181d 100%)' }}
                    onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'RESET_USED' })}
                    title="Tap to reset Fuel Used"
                  >
                    <div style={{ fontSize: '12px', color: '#aeb5c0' }}>Fuel Used</div>
                    <div style={{ fontSize: '19px', fontWeight: 600, color: '#00ffff' }}>
                      {eis.fuel.fuelUsedGal.toFixed(1)}<span style={{ fontSize: '11px' }}>GAL</span>
                    </div>
                  </button>

                  {/* Segmented Fuel Remaining | Add Card (Exact 100_app_engine__fuel_tab.png!) */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 0.65fr', gap: '1px', background: '#3a404a', borderRadius: '8px', overflow: 'hidden', border: '1px solid #3c424d' }}>
                    <button
                      type="button"
                      style={{ background: 'linear-gradient(180deg, #272b31 0%, #15181d 100%)', border: 'none', padding: '7px 6px', textAlign: 'center', cursor: 'pointer' }}
                      onClick={() => setFuelAddOpen((v) => !v)}
                    >
                      <div style={{ fontSize: '11.5px', color: '#aeb5c0' }}>Fuel Remaining</div>
                      <div style={{ fontSize: '18px', fontWeight: 600, color: '#00ffff' }}>
                        {eis.fuel.fuelRemainingGal.toFixed(1)}<span style={{ fontSize: '10.5px' }}>GAL</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      style={{ background: fuelAddOpen ? '#184b85' : 'linear-gradient(180deg, #2d3138 0%, #181a1f 100%)', border: 'none', color: '#ffffff', fontSize: '16px', fontWeight: 500, cursor: 'pointer' }}
                      onClick={() => setFuelAddOpen((v) => !v)}
                    >
                      Add
                    </button>
                  </div>

                  {/* Quick Fuel Totalizer Drawer when Add tapped */}
                  {fuelAddOpen && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px' }}>
                      <button type="button" class="axis-pill-btn cyan-outline" style={{ height: '30px', fontSize: '11px', padding: 0 }} onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'FULL' })}>Full</button>
                      <button type="button" class="axis-pill-btn" style={{ height: '30px', fontSize: '11px', padding: 0 }} onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'TABS' })}>Tabs</button>
                      <button type="button" class="axis-pill-btn" style={{ height: '30px', fontSize: '11px', padding: 0 }} onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'SYNC' })}>Sync</button>
                      <button type="button" class="axis-pill-btn" style={{ height: '30px', fontSize: '11px', padding: 0 }} onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'DELTA', deltaGal: 5 })}>+5G</button>
                      <button type="button" class="axis-pill-btn" style={{ height: '30px', fontSize: '11px', padding: 0 }} onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'DELTA', deltaGal: -5 })}>−5G</button>
                      <button type="button" class="axis-pill-btn" style={{ height: '30px', fontSize: '11px', padding: 0 }} onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'DELTA', deltaGal: -1 })}>−1G</button>
                      <button type="button" class="axis-pill-btn" style={{ height: '30px', fontSize: '11px', padding: 0 }} onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'DELTA', deltaGal: 1 })}>+1G</button>
                      <button type="button" class="axis-pill-btn" style={{ height: '30px', fontSize: '11px', padding: 0 }} onClick={() => onCommand({ type: 'EIS_FUEL_SET', action: 'RESET_USED' })}>Rst</button>
                    </div>
                  )}

                  {/* Authentic Trainer Fuel Telemetry Lines */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', padding: '4px 2px', fontSize: '13.5px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#cfd4dc' }}>FUEL GPH</span>
                      <span style={{ color: '#ffffff', fontWeight: 600 }}>{calGph.toFixed(1)}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#cfd4dc' }}>Endurance</span>
                      <span style={{ color: '#ffffff', fontWeight: 600 }}>{formatEndurance(eis.fuel.enduranceSec)}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#cfd4dc' }}>No-Wind Range</span>
                      <span style={{ color: '#ffffff', fontWeight: 600 }}>
                        {eis.fuel.rangeNm !== null ? `${eis.fuel.rangeNm}` : '----'}<span style={{ fontSize: '10.5px', color: '#aeb5c0' }}>NM</span>
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#cfd4dc' }}>Economy</span>
                      <span style={{ color: '#ffffff', fontWeight: 600 }}>
                        {eis.fuel.economyNmPerGal !== null ? `${eis.fuel.economyNmPerGal}` : '----'}<span style={{ fontSize: '10.5px', color: '#aeb5c0' }}>NMPG</span>
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#cfd4dc' }}>Fuel at Dest</span>
                      <span
                        style={{
                          fontWeight: 600,
                          color:
                            eis.fuel.galAtDest === null
                              ? '#ffffff'
                              : eis.fuel.galAtDest < 0
                                ? '#ff3b30'
                                : eis.fuel.galAtDest < Math.max(5.5, calGph * 0.75)
                                  ? '#ffbe00'
                                  : '#24e05a',
                        }}
                      >
                        {eis.fuel.galAtDest !== null ? `${eis.fuel.galAtDest.toFixed(1)}GAL` : '----'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Twin Vertical Fuel Tank Bars + Imbalance Alert (Exact 100_app_engine__fuel_tab.png!) */}
                <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-end', gap: '16px', paddingBottom: '2px' }}>
                  {[
                    { key: 'L', gal: eng.fuelLeftGal },
                    { key: 'TOTAL', gal: eng.fuelLeftGal + eng.fuelRightGal },
                    { key: 'R', gal: eng.fuelRightGal },
                  ].map((item) => {
                    if (item.key === 'TOTAL') {
                      return (
                        <div key="tot" style={{ textAlign: 'center', alignSelf: 'center', lineHeight: 1.15 }}>
                          <div style={{ fontSize: '11px', color: '#aeb5c0', fontWeight: 600 }}>FUEL</div>
                          <div style={{ fontSize: '11px', color: '#aeb5c0', fontWeight: 600 }}>GAL</div>
                          <div style={{ fontSize: '18px', fontWeight: 700, color: '#ffffff' }}>{Math.round(item.gal)}</div>
                          {Math.abs(eng.fuelLeftGal - eng.fuelRightGal) >= 4 && (
                            <div style={{ fontSize: '10px', color: '#ffbe00', fontWeight: 700 }}>IMBAL</div>
                          )}
                        </div>
                      );
                    }
                    const pct = Math.max(0, Math.min(100, (item.gal / maxFuelTank) * 100));
                    return (
                      <div key={item.key} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
                        <span style={{ fontSize: '15px', fontWeight: 700, color: '#ffffff' }}>{Math.round(item.gal)}</span>
                        <div style={{ width: '16px', height: '64px', border: '1px solid #c4cad4', background: '#050608', display: 'flex', alignItems: 'flex-end' }}>
                          <div
                            style={{
                              width: '100%',
                              height: `${pct}%`,
                              background: item.gal < 4 ? '#ff3b30' : item.gal < 8 ? '#ffd000' : '#26a8ff',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right Column: Live Moving Map with Fuel Range Ring (Exact 100_app_engine__fuel_tab.png!) */}
              {world && (
                <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, borderRadius: '6px', overflow: 'hidden', border: '1px solid #2b3340' }}>
                  <MovingMap
                    state={state}
                    world={world}
                    onCommand={onCommand}
                    initialRangeNm={30}
                    compact
                    compactHeight="100%"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Exact 099_app_engine__mode.png Mode Picker Modal (Monitor | Lean | Normalize) */}
      {modePickerOpen && (
        <div class="axis-right-modal-backdrop top-aligned" onClick={() => setModePickerOpen(false)}>
          <div
            class="axis-trainer-modal"
            style={{ width: '360px', padding: '10px 14px 14px', display: 'flex', flexDirection: 'column', gap: '8px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar">
              <button type="button" class="axis-modal-back-btn" onClick={() => setModePickerOpen(false)}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">Mode</span>
              <span style={{ width: '26px' }} />
            </div>
            {(
              [
                ['MONITOR', 'Monitor', !isLean && !isNormalize],
                ['LEAN', 'Lean', isLean],
                ['NORMALIZE', 'Normalize', isNormalize],
              ] as const
            ).map(([k, label, active]) => (
              <button
                key={k}
                type="button"
                class={`axis-pill-btn ${active ? 'selected' : ''}`}
                style={{ height: '54px', fontSize: '19px', fontWeight: 500 }}
                onClick={() => {
                  if (k === 'NORMALIZE') {
                    setNormalizeBase(eis.cylinders.map((c) => ({ chtF: c.chtF, egtF: c.egtF })));
                    onCommand({ type: 'EIS_SET_LEAN_MODE', mode: 'MONITOR' });
                  } else {
                    setNormalizeBase(null);
                    onCommand({ type: 'EIS_SET_LEAN_MODE', mode: k });
                  }
                  setModePickerOpen(false);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Exact 101_app_engine__menu.png EIS Menu Modal (Fuel Flow Calibration | Mode | Reset) */}
      {menuOpen && (
        <div class="axis-right-modal-backdrop" onClick={closeMenu}>
          <div
            class="axis-trainer-modal"
            style={{ width: '370px', padding: '10px 14px 14px', display: 'flex', flexDirection: 'column', gap: '8px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar">
              <button type="button" class="axis-modal-back-btn" onClick={closeMenu}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">EIS Menu</span>
              <span style={{ width: '26px' }} />
            </div>
            <div class="axis-menu-stack">
              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row focused"
                  onClick={() => {
                    closeMenu();
                    setCalModalOpen(true);
                  }}
                >
                  <span>Fuel Flow Calibration</span>
                  <span class="axis-menu-row-val">{fuelFlowCalPct >= 0 ? `+${fuelFlowCalPct}%` : `${fuelFlowCalPct}%`}</span>
                </button>
              </div>
              <div class="axis-menu-group">
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    closeMenu();
                    setModePickerOpen(true);
                  }}
                >
                  <span>Mode</span>
                  <span class="axis-menu-row-val">{isNormalize ? 'Normalize' : isLean ? 'Lean' : 'Monitor'}</span>
                </button>
                <button
                  type="button"
                  class="axis-menu-row"
                  onClick={() => {
                    setNormalizeBase(null);
                    onCommand({ type: 'EIS_RESET_LEAN' });
                    closeMenu();
                  }}
                >
                  <span>Reset</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fuel Flow Calibration Sub-Modal */}
      {calModalOpen && (
        <div class="axis-right-modal-backdrop top-aligned" onClick={() => setCalModalOpen(false)}>
          <div
            class="axis-trainer-modal"
            style={{ width: '360px', padding: '12px 14px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="axis-modal-topbar">
              <button type="button" class="axis-modal-back-btn" onClick={() => setCalModalOpen(false)}>
                <svg width="24" height="20" viewBox="0 0 24 20">
                  <path d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z" fill="#ffffff" />
                </svg>
              </button>
              <span class="axis-modal-title">Fuel Flow Calibration</span>
              <span style={{ width: '26px' }} />
            </div>
            <div class="axis-card" style={{ padding: '12px', textAlign: 'center' }}>
              <div style={{ fontSize: '12.5px', color: '#9ea5b0' }}>K-Factor Trim Adjustment</div>
              <div style={{ fontSize: '28px', fontWeight: 700, color: '#00ffff' }}>
                {fuelFlowCalPct >= 0 ? `+${fuelFlowCalPct}%` : `${fuelFlowCalPct}%`}
              </div>
              <div style={{ fontSize: '13px', color: '#cfd4dc', marginTop: '4px' }}>
                Raw {eng.fuelFlowGph.toFixed(1)} GPH → Calibrated {calGph.toFixed(1)} GPH
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
              <button type="button" class="axis-pill-btn" onClick={() => saveCalPct(fuelFlowCalPct - 1)}>−1%</button>
              <button type="button" class="axis-pill-btn" onClick={() => saveCalPct(0)}>Reset 0%</button>
              <button type="button" class="axis-pill-btn cyan-outline" onClick={() => saveCalPct(fuelFlowCalPct + 1)}>+1%</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
