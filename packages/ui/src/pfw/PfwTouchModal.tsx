import { useState } from 'preact/hooks';
import type { AxisState, CdiSource, DisplayCommand } from '@axis/protocol';
import type { PfwTouchTarget } from './PfwCanvas.js';
import { GarminBackspaceIcon, GarminEnterIcon } from '../components/AxisTouchKeyboard.js';

export interface PfwTouchModalProps {
  target: Exclude<PfwTouchTarget, null | 'HSI_CENTER'>;
  state: AxisState;
  onClose: () => void;
  onCommand: (cmd: DisplayCommand) => void;
  baroUnits?: 'IN' | 'HPA';
  onToggleBaroUnits?: () => void;
}

function pad3(deg: number): string {
  const n = ((Math.round(deg) % 360) + 360) % 360;
  return String(n === 0 ? 360 : n).padStart(3, '0');
}

/**
 * Direct-touch Garmin AXIS PFD Control Modals (Baro, Selected Altitude, Selected Heading,
 * CDI/Course, Selected Airspeed, and Quick GFC 500 AFCS Controller).
 */
export function PfwTouchModal({
  target,
  state,
  onClose,
  onCommand,
  baroUnits = 'IN',
  onToggleBaroUnits,
}: PfwTouchModalProps) {
  const [digits, setDigits] = useState<string>('');
  const bugs = state.bugs;
  const afcs = state.afcs;
  const t = state.telemetry;

  const title =
    target === 'BARO'
      ? 'BARO'
      : target === 'ALT_BUG'
        ? 'Selected Altitude'
        : target === 'HDG_PILL'
          ? 'Selected Heading'
          : target === 'DTK_PILL'
            ? 'CDI & Course'
            : target === 'IAS_BUG'
              ? 'Selected Airspeed'
              : 'Automatic Flight Control System';

  const maxDigits = target === 'BARO' ? 4 : target === 'ALT_BUG' ? 5 : 3;

  const pushDigit = (d: string) => {
    setDigits((prev) => (prev.length >= maxDigits ? prev : prev + d));
  };

  const displayText = (() => {
    if (target === 'BARO') {
      if (baroUnits === 'HPA') {
        if (digits.length > 0) return `${digits.padEnd(4, '_')} HPA`;
        return bugs.baroStd ? 'STD (1013)' : `${Math.round(bugs.baroInHg * 33.8639)} HPA`;
      }
      if (digits.length > 0) {
        const padded = digits.padEnd(4, '_');
        return `${padded.slice(0, 2)}.${padded.slice(2)} IN`;
      }
      return bugs.baroStd ? 'STD (29.92)' : `${bugs.baroInHg.toFixed(2)} IN`;
    }
    if (target === 'ALT_BUG') {
      return digits.length > 0 ? `${digits} FT` : `${Math.round(bugs.selectedAltitudeFt)} FT`;
    }
    if (target === 'HDG_PILL') {
      return digits.length > 0 ? `${digits.padEnd(3, '_')}°` : `${pad3(bugs.selectedHeadingDeg)}°`;
    }
    if (target === 'DTK_PILL') {
      return digits.length > 0 ? `${digits.padEnd(3, '_')}°` : `${pad3(bugs.selectedCourseDeg)}°`;
    }
    if (target === 'IAS_BUG') {
      return digits.length > 0 ? `${digits} KT` : `${Math.round(bugs.selectedIasKt)} KT`;
    }
    return '';
  })();

  const commitDigits = () => {
    if (digits.length === 0) {
      onClose();
      return;
    }
    const val = parseInt(digits, 10);
    if (!Number.isFinite(val)) {
      onClose();
      return;
    }
    if (target === 'BARO') {
      const inHg =
        baroUnits === 'HPA'
          ? val / 33.8639
          : digits.length >= 4
            ? val / 100
            : digits.length === 3
              ? val / 10
              : val;
      if (inHg >= 27.5 && inHg <= 31.5) {
        onCommand({ type: 'BUG_SET_BARO', baroInHg: Number(inHg.toFixed(2)) });
      }
    } else if (target === 'ALT_BUG') {
      const clamped = Math.max(-1000, Math.min(30000, val));
      onCommand({ type: 'BUG_SET_ALT', altitudeFt: clamped });
    } else if (target === 'HDG_PILL') {
      const hdg = ((val % 360) + 360) % 360;
      onCommand({ type: 'BUG_SET_HDG', headingDeg: hdg === 0 ? 360 : hdg });
    } else if (target === 'DTK_PILL') {
      const crs = ((val % 360) + 360) % 360;
      onCommand({ type: 'BUG_SET_CRS', courseDeg: crs === 0 ? 360 : crs });
    } else if (target === 'IAS_BUG') {
      const delta = Math.round(Math.max(40, Math.min(200, val)) - bugs.selectedIasKt);
      if (delta !== 0) onCommand({ type: 'AFCS_WHEEL_STEP', delta });
    }
    onClose();
  };

  const cdiSources: CdiSource[] = ['GPS', 'VOR1', 'LOC1', 'VOR2'];

  return (
    <div class="axis-right-modal-backdrop tune-aligned" onClick={onClose}>
      <div
        class="axis-trainer-modal"
        style={{
          width: target === 'AFCS_FMA' ? '456px' : '436px',
          minHeight: target === 'AFCS_FMA' ? '340px' : '432px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '10px 14px 14px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Title Bar with Curved Back Arrow */}
        <div class="axis-modal-topbar" style={{ marginBottom: '10px' }}>
          <button type="button" class="axis-modal-back-btn" onClick={onClose} title="Back">
            <svg width="24" height="20" viewBox="0 0 24 20">
              <path
                d="M9 4 L2 10 L9 16 V12 C15 12 19 13.5 22 18 C21 11 16.5 7.5 9 7.5 Z"
                fill="#ffffff"
              />
            </svg>
          </button>
          <span class="axis-modal-title">{title}</span>
          <span style={{ width: '24px' }} />
        </div>

        {target === 'AFCS_FMA' ? (() => {
          /* Exact 029_pfd_touch_afcs.png Garmin AXIS Automatic Flight Control System Modal! */
          const ledBar = (active: boolean, armed = false) => (
            <span
              style={{
                width: '36px',
                height: '5px',
                borderRadius: '2.5px',
                background: active ? '#00ff00' : armed ? '#ffffff' : '#101318',
                boxShadow: active ? '0 0 6px #00ff00' : 'none',
              }}
            />
          );
          const afcsKey = (opts: {
            label: string;
            active?: boolean;
            armed?: boolean;
            blue?: boolean;
            boxed?: boolean;
            multiline?: [string, string];
            onClick: () => void;
          }) => (
            <button
              type="button"
              onClick={opts.onClick}
              style={{
                height: '66px',
                borderRadius: '8px',
                border: opts.blue
                  ? '1.5px solid #45a8ff'
                  : opts.active
                    ? '2px solid #00f0ff'
                    : '1px solid #30353d',
                background: opts.blue
                  ? 'linear-gradient(180deg, #3290e8 0%, #1558a8 100%)'
                  : 'linear-gradient(180deg, #2d3138 0%, #16181c 100%)',
                color: '#ffffff',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                cursor: 'pointer',
                padding: '4px',
              }}
            >
              {opts.multiline ? (
                <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.05, fontSize: '15px', fontWeight: 500, color: '#d0d5dd' }}>
                  <span>{opts.multiline[0]}</span>
                  <span>{opts.multiline[1]}</span>
                </div>
              ) : opts.boxed ? (
                <span
                  style={{
                    fontSize: '16px',
                    fontWeight: 700,
                    padding: '1px 7px',
                    borderRadius: '3px',
                    background: opts.blue ? '#0b0e12' : 'transparent',
                    border: opts.blue ? '1px solid #0b0e12' : '1.5px solid #e6eaf0',
                    color: '#ffffff',
                    lineHeight: 1.15,
                  }}
                >
                  {opts.label}
                </span>
              ) : (
                <span style={{ fontSize: '17px', fontWeight: 600, color: '#ffffff' }}>{opts.label}</span>
              )}
              {!opts.multiline && ledBar(Boolean(opts.active), Boolean(opts.armed))}
            </button>
          );

          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', flex: 1, paddingTop: '4px' }}>
              {/* Top Row: FD | [AP] | Blue [LVL] | ESP (Exact 029_pfd_touch_afcs.png!) */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px' }}>
                {afcsKey({ label: 'FD', active: afcs.fdActive, onClick: () => onCommand({ type: 'AFCS_TOGGLE_FD' }) })}
                {afcsKey({ label: 'AP', active: afcs.apEngaged, boxed: true, onClick: () => onCommand({ type: 'AFCS_TOGGLE_AP' }) })}
                {afcsKey({
                  label: 'LVL',
                  active: afcs.lateralActive === 'LVL',
                  blue: true,
                  boxed: true,
                  onClick: () => onCommand({ type: 'AFCS_PRESS_LVL' }),
                })}
                {afcsKey({
                  label: 'ESP',
                  active: true,
                  onClick: () => onCommand({ type: 'AFCS_TOGGLE_YD' }),
                })}
              </div>

              <div style={{ height: '1px', background: '#262b33' }} />

              {/* Lower Split Grid: Left 2x2 Lateral (APR/NAV, HDG/TRK) | Vertical Divider | Right 2x3 Vertical (IAS/VNAV, VS/ALT, Nose Down/Up) */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1px 1fr', gap: '14px', alignItems: 'start', flex: 1 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  {afcsKey({
                    label: 'APR',
                    active: afcs.verticalActive === 'GP' || afcs.verticalActive === 'GS',
                    armed: afcs.apprArmed,
                    onClick: () => onCommand({ type: 'AFCS_TOGGLE_APR' }),
                  })}
                  {afcsKey({
                    label: 'NAV',
                    active: afcs.fdActive && (afcs.lateralActive === 'GPS' || afcs.lateralActive === 'VOR' || afcs.lateralActive === 'LOC'),
                    armed: afcs.lateralArmed !== null,
                    onClick: () => onCommand({ type: 'AFCS_SELECT_LATERAL', mode: 'NAV' }),
                  })}
                  {afcsKey({
                    label: 'HDG',
                    active: afcs.fdActive && afcs.lateralActive === 'HDG',
                    onClick: () => onCommand({ type: 'AFCS_SELECT_LATERAL', mode: 'HDG' }),
                  })}
                  {afcsKey({
                    label: 'TRK',
                    active: afcs.fdActive && afcs.lateralActive === 'TRK',
                    onClick: () => onCommand({ type: 'AFCS_SELECT_LATERAL', mode: 'TRK' }),
                  })}
                </div>

                <div style={{ width: '1px', height: '100%', minHeight: '210px', background: '#262b33' }} />

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  {afcsKey({
                    label: 'IAS',
                    active: afcs.fdActive && afcs.verticalActive === 'IAS',
                    onClick: () => onCommand({ type: 'AFCS_SELECT_VERTICAL', mode: 'IAS' }),
                  })}
                  {afcsKey({
                    label: 'VNAV',
                    active: afcs.verticalActive === 'VPTH',
                    armed: afcs.vnavArmed,
                    onClick: () => onCommand({ type: 'AFCS_TOGGLE_VNAV' }),
                  })}
                  {afcsKey({
                    label: 'VS',
                    active: afcs.fdActive && afcs.verticalActive === 'VS',
                    onClick: () => onCommand({ type: 'AFCS_SELECT_VERTICAL', mode: 'VS' }),
                  })}
                  {afcsKey({
                    label: 'ALT',
                    active: afcs.fdActive && (afcs.verticalActive === 'ALT' || afcs.verticalActive === 'ALTS'),
                    armed: afcs.verticalArmed === 'ALTS',
                    onClick: () => onCommand({ type: 'AFCS_SELECT_VERTICAL', mode: 'ALT' }),
                  })}
                  {afcsKey({
                    label: 'Nose Down',
                    multiline: ['Nose', 'Down'],
                    onClick: () => onCommand({ type: 'AFCS_WHEEL_STEP', delta: -1 }),
                  })}
                  {afcsKey({
                    label: 'Nose Up',
                    multiline: ['Nose', 'Up'],
                    onClick: () => onCommand({ type: 'AFCS_WHEEL_STEP', delta: 1 }),
                  })}
                </div>
              </div>
            </div>
          );
        })() : (
          /* Numeric Circular Keypad + Context Action Buttons (Exact Trainer Modal Aesthetic!) */
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
            {target === 'DTK_PILL' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                {cdiSources.map((src) => (
                  <button
                    key={src}
                    type="button"
                    class={`axis-pill-btn ${state.cdiSource === src ? 'active-cyan' : ''}`}
                    style={{ height: '40px', fontSize: '15px', fontWeight: 600 }}
                    onClick={() => onCommand({ type: 'CDI_CYCLE_SOURCE', source: src })}
                  >
                    {src}
                  </button>
                ))}
              </div>
            )}

            <div class="axis-tune-body" style={{ gridTemplateColumns: '1fr 1px 136px', gap: '12px', flex: 1 }}>
              <div class="axis-tune-left" style={{ justifyContent: 'flex-start', gap: '14px' }}>
                <div
                  style={{
                    background: '#00f0ff',
                    color: '#000000',
                    borderRadius: '3px',
                    padding: '3px 10px',
                    fontSize: '28px',
                    fontWeight: 700,
                    letterSpacing: '0.02em',
                    alignSelf: 'center',
                  }}
                >
                  {displayText}
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 66px)',
                    justifyContent: 'center',
                    gap: '12px 16px',
                  }}
                >
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                    <button key={d} type="button" class="axis-circle-key" onClick={() => pushDigit(d)}>
                      {d}
                    </button>
                  ))}
                  {target === 'ALT_BUG' ? (
                    <button
                      type="button"
                      class="axis-circle-key"
                      style={{ fontSize: '18px' }}
                      onClick={() => setDigits((p) => (p.startsWith('-') ? p.slice(1) : `-${p}`))}
                    >
                      +/−
                    </button>
                  ) : (
                    <div />
                  )}
                  <button type="button" class="axis-circle-key" onClick={() => pushDigit('0')}>
                    0
                  </button>
                  {target === 'ALT_BUG' ? (
                    <button
                      type="button"
                      class="axis-circle-key"
                      style={{ fontSize: '18px' }}
                      onClick={() => setDigits((p) => (p.length + 3 <= maxDigits ? `${p}000` : `${p}00`.slice(0, maxDigits)))}
                    >
                      000
                    </button>
                  ) : target === 'BARO' ? (
                    <button type="button" class="axis-circle-key" onClick={() => { /* decimal auto-formatted */ }}>
                      .
                    </button>
                  ) : (
                    <div />
                  )}
                </div>
              </div>

              {/* Exact 024_pfd_touch_alt.png vertical divider */}
              <div style={{ width: '1px', height: '100%', background: '#3a404a' }} />

              {/* Right Action Column */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <button
                  type="button"
                  class="axis-pill-btn"
                  style={{ height: '54px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                  onClick={() => setDigits((p) => p.slice(0, -1))}
                  title="Backspace"
                >
                  <GarminBackspaceIcon />
                </button>

                {target === 'BARO' && (
                  <>
                    <button
                      type="button"
                      class={`axis-pill-btn ${bugs.baroStd ? 'active-cyan' : ''}`}
                      style={{ height: '48px', fontSize: '16px', fontWeight: 600 }}
                      onClick={() => {
                        onCommand({ type: 'BUG_TOGGLE_STD_BARO' });
                        onClose();
                      }}
                    >
                      {baroUnits === 'HPA' ? 'STD 1013' : 'STD 29.92'}
                    </button>
                    {onToggleBaroUnits && (
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '42px', fontSize: '14.5px', fontWeight: 600, color: '#00ffff' }}
                        onClick={() => {
                          setDigits('');
                          onToggleBaroUnits();
                        }}
                      >
                        Units: {baroUnits}
                      </button>
                    )}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '44px', fontSize: '16px' }}
                        onClick={() =>
                          onCommand({
                            type: 'BUG_SET_BARO',
                            baroInHg: Number((bugs.baroInHg - (baroUnits === 'HPA' ? 1 / 33.8639 : 0.01)).toFixed(2)),
                          })
                        }
                      >
                        {baroUnits === 'HPA' ? '−1' : '−.01'}
                      </button>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '44px', fontSize: '16px' }}
                        onClick={() =>
                          onCommand({
                            type: 'BUG_SET_BARO',
                            baroInHg: Number((bugs.baroInHg + (baroUnits === 'HPA' ? 1 / 33.8639 : 0.01)).toFixed(2)),
                          })
                        }
                      >
                        {baroUnits === 'HPA' ? '+1' : '+.01'}
                      </button>
                    </div>
                  </>
                )}

                {target === 'ALT_BUG' && (
                  <>
                    <button
                      type="button"
                      class="axis-pill-btn"
                      style={{ height: '46px', fontSize: '14.5px' }}
                      onClick={() => {
                        onCommand({ type: 'BUG_SET_ALT', altitudeFt: Math.round(t.indicatedAltFt / 100) * 100 });
                        onClose();
                      }}
                    >
                      Set To Current
                    </button>
                    <button
                      type="button"
                      class="axis-pill-btn"
                      disabled={bugs.minimumsFt === null}
                      style={{ height: '42px', fontSize: '13.5px', opacity: bugs.minimumsFt === null ? 0.45 : 1 }}
                      onClick={() => {
                        if (bugs.minimumsFt !== null) {
                          onCommand({ type: 'BUG_SET_ALT', altitudeFt: Math.round(bugs.minimumsFt / 100) * 100 });
                          onClose();
                        }
                      }}
                    >
                      Set To Minimums
                    </button>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '44px', fontSize: '14px' }}
                        onClick={() => onCommand({ type: 'BUG_SET_ALT', altitudeFt: Math.max(0, bugs.selectedAltitudeFt - 100) })}
                      >
                        −100
                      </button>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '44px', fontSize: '14px' }}
                        onClick={() => onCommand({ type: 'BUG_SET_ALT', altitudeFt: bugs.selectedAltitudeFt + 100 })}
                      >
                        +100
                      </button>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '44px', fontSize: '14px' }}
                        onClick={() => onCommand({ type: 'BUG_SET_ALT', altitudeFt: Math.max(0, bugs.selectedAltitudeFt - 1000) })}
                      >
                        −1000
                      </button>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '44px', fontSize: '14px' }}
                        onClick={() => onCommand({ type: 'BUG_SET_ALT', altitudeFt: bugs.selectedAltitudeFt + 1000 })}
                      >
                        +1000
                      </button>
                    </div>
                  </>
                )}

                {target === 'HDG_PILL' && (
                  <>
                    <button
                      type="button"
                      class="axis-pill-btn"
                      style={{ height: '50px', fontSize: '15px' }}
                      onClick={() => {
                        onCommand({ type: 'BUG_SYNC_HDG' });
                        onClose();
                      }}
                    >
                      Set To Current
                    </button>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '44px', fontSize: '15px' }}
                        onClick={() =>
                          onCommand({ type: 'BUG_SET_HDG', headingDeg: ((bugs.selectedHeadingDeg - 10 + 360) % 360) || 360 })
                        }
                      >
                        −10°
                      </button>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '44px', fontSize: '15px' }}
                        onClick={() =>
                          onCommand({ type: 'BUG_SET_HDG', headingDeg: ((bugs.selectedHeadingDeg + 10) % 360) || 360 })
                        }
                      >
                        +10°
                      </button>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '44px', fontSize: '15px' }}
                        onClick={() =>
                          onCommand({ type: 'BUG_SET_HDG', headingDeg: ((bugs.selectedHeadingDeg - 1 + 360) % 360) || 360 })
                        }
                      >
                        −1°
                      </button>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '44px', fontSize: '15px' }}
                        onClick={() =>
                          onCommand({ type: 'BUG_SET_HDG', headingDeg: ((bugs.selectedHeadingDeg + 1) % 360) || 360 })
                        }
                      >
                        +1°
                      </button>
                    </div>
                  </>
                )}

                {target === 'DTK_PILL' && (
                  <>
                    <button
                      type="button"
                      class={`axis-pill-btn ${state.flightPlan.obsActive ? 'active-cyan' : ''}`}
                      style={{ height: '48px', fontSize: '16px' }}
                      onClick={() => onCommand({ type: 'FPL_TOGGLE_OBS' })}
                    >
                      OBS
                    </button>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '44px', fontSize: '15px' }}
                        onClick={() =>
                          onCommand({ type: 'BUG_SET_CRS', courseDeg: ((bugs.selectedCourseDeg - 5 + 360) % 360) || 360 })
                        }
                      >
                        −5°
                      </button>
                      <button
                        type="button"
                        class="axis-pill-btn"
                        style={{ height: '44px', fontSize: '15px' }}
                        onClick={() =>
                          onCommand({ type: 'BUG_SET_CRS', courseDeg: ((bugs.selectedCourseDeg + 5) % 360) || 360 })
                        }
                      >
                        +5°
                      </button>
                    </div>
                  </>
                )}

                {target === 'IAS_BUG' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                    <button
                      type="button"
                      class="axis-pill-btn"
                      style={{ height: '46px', fontSize: '15px' }}
                      onClick={() => onCommand({ type: 'AFCS_WHEEL_STEP', delta: -1 })}
                    >
                      −1 KT
                    </button>
                    <button
                      type="button"
                      class="axis-pill-btn"
                      style={{ height: '46px', fontSize: '15px' }}
                      onClick={() => onCommand({ type: 'AFCS_WHEEL_STEP', delta: 1 })}
                    >
                      +1 KT
                    </button>
                    <button
                      type="button"
                      class="axis-pill-btn"
                      style={{ height: '46px', fontSize: '15px' }}
                      onClick={() => onCommand({ type: 'AFCS_WHEEL_STEP', delta: -5 })}
                    >
                      −5 KT
                    </button>
                    <button
                      type="button"
                      class="axis-pill-btn"
                      style={{ height: '46px', fontSize: '15px' }}
                      onClick={() => onCommand({ type: 'AFCS_WHEEL_STEP', delta: 5 })}
                    >
                      +5 KT
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  class="axis-pill-btn cyan-outline"
                  style={{ height: '58px', marginTop: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                  onClick={commitDigits}
                >
                  <GarminEnterIcon />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
