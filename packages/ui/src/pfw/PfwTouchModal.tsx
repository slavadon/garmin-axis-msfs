import { useState } from 'preact/hooks';
import type { AxisState, CdiSource, DisplayCommand } from '@axis/protocol';
import type { PfwTouchTarget } from './PfwCanvas.js';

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
      ? 'Baro Control'
      : target === 'ALT_BUG'
        ? 'Selected Altitude'
        : target === 'HDG_PILL'
          ? 'Selected Heading'
          : target === 'DTK_PILL'
            ? 'CDI & Course'
            : target === 'IAS_BUG'
              ? 'Selected Airspeed'
              : 'AFCS Flight Control';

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

        {target === 'AFCS_FMA' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
            {/* Live AFCS Status Readout */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr 1fr',
                background: 'rgba(0, 22, 54, 0.85)',
                border: '1px solid #2b4a7a',
                borderRadius: '8px',
                padding: '8px 10px',
                textAlign: 'center',
              }}
            >
              <div>
                <div style={{ fontSize: '11px', color: '#9ea6b2' }}>LATERAL</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: afcs.fdActive || afcs.apEngaged ? '#00ff00' : '#7b828d' }}>
                  {afcs.fdActive || afcs.apEngaged ? afcs.lateralActive : 'OFF'}
                </div>
                {afcs.lateralArmed && <div style={{ fontSize: '11px', color: '#ffffff' }}>{afcs.lateralArmed}</div>}
              </div>
              <div style={{ borderLeft: '1px solid #162a48', borderRight: '1px solid #162a48' }}>
                <div style={{ fontSize: '11px', color: '#9ea6b2' }}>ENGAGE</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: afcs.apEngaged ? '#00ff00' : afcs.fdActive ? '#00ffff' : '#7b828d' }}>
                  {afcs.apEngaged ? (afcs.ydEngaged ? 'AP YD' : 'AP') : afcs.fdActive ? 'FD' : 'OFF'}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '11px', color: '#9ea6b2' }}>VERTICAL</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: afcs.fdActive || afcs.apEngaged ? '#00ff00' : '#7b828d' }}>
                  {afcs.fdActive || afcs.apEngaged ? afcs.verticalActive : 'OFF'}
                </div>
                {afcs.verticalArmed && <div style={{ fontSize: '11px', color: '#ffffff' }}>{afcs.verticalArmed}</div>}
              </div>
            </div>

            {/* Engage / Safety Row */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
              <button
                type="button"
                class={`axis-pill-btn ${afcs.fdActive ? 'active-cyan' : ''}`}
                style={{ height: '54px', fontSize: '18px', fontWeight: 600 }}
                onClick={() => onCommand({ type: 'AFCS_TOGGLE_FD' })}
              >
                FD
              </button>
              <button
                type="button"
                class={`axis-pill-btn ${afcs.apEngaged ? 'active-cyan' : ''}`}
                style={{ height: '54px', fontSize: '18px', fontWeight: 600 }}
                onClick={() => onCommand({ type: 'AFCS_TOGGLE_AP' })}
              >
                AP
              </button>
              <button
                type="button"
                class={`axis-pill-btn ${afcs.ydEngaged ? 'active-cyan' : ''}`}
                style={{ height: '54px', fontSize: '18px', fontWeight: 600 }}
                onClick={() => onCommand({ type: 'AFCS_TOGGLE_YD' })}
              >
                YD
              </button>
              <button
                type="button"
                class="axis-pill-btn"
                style={{ height: '54px', fontSize: '18px', fontWeight: 700, color: '#00ffff', borderColor: '#23a8ff' }}
                onClick={() => onCommand({ type: 'AFCS_PRESS_LVL' })}
              >
                LVL
              </button>
            </div>

            {/* Lateral Modes */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
              {(['HDG', 'TRK', 'NAV'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  class={`axis-pill-btn ${afcs.lateralActive === m || (m === 'NAV' && afcs.lateralActive === 'GPS') ? 'active-cyan' : ''}`}
                  style={{ height: '50px', fontSize: '17px' }}
                  onClick={() => onCommand({ type: 'AFCS_SELECT_LATERAL', mode: m })}
                >
                  {m}
                </button>
              ))}
              <button
                type="button"
                class={`axis-pill-btn ${afcs.apprArmed ? 'active-cyan' : ''}`}
                style={{ height: '50px', fontSize: '17px' }}
                onClick={() => onCommand({ type: 'AFCS_TOGGLE_APR' })}
              >
                APR
              </button>
            </div>

            {/* Vertical Modes */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
              {(['ALT', 'VS', 'IAS'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  class={`axis-pill-btn ${afcs.verticalActive === m ? 'active-cyan' : ''}`}
                  style={{ height: '50px', fontSize: '17px' }}
                  onClick={() => onCommand({ type: 'AFCS_SELECT_VERTICAL', mode: m })}
                >
                  {m}
                </button>
              ))}
              <button
                type="button"
                class={`axis-pill-btn ${afcs.vnavArmed ? 'active-cyan' : ''}`}
                style={{ height: '50px', fontSize: '17px' }}
                onClick={() => onCommand({ type: 'AFCS_TOGGLE_VNAV' })}
              >
                VNV
              </button>
            </div>

            {/* Pitch / VS / IAS Nose-Down & Nose-Up Wheel */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginTop: 'auto' }}>
              <button
                type="button"
                class="axis-pill-btn"
                style={{ height: '50px', fontSize: '16px' }}
                onClick={() => onCommand({ type: 'AFCS_WHEEL_STEP', delta: -1 })}
              >
                NOSE DN ▼
              </button>
              <button
                type="button"
                class="axis-pill-btn"
                style={{ height: '50px', fontSize: '16px' }}
                onClick={() => onCommand({ type: 'AFCS_WHEEL_STEP', delta: 1 })}
              >
                NOSE UP ▲
              </button>
              <button
                type="button"
                class="axis-pill-btn"
                style={{ height: '50px', fontSize: '16px', color: '#ffd000' }}
                onClick={() => onCommand({ type: 'AFCS_PRESS_TOGA' })}
              >
                TO/GA
              </button>
            </div>
          </div>
        ) : (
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

            <div class="axis-tune-body" style={{ gridTemplateColumns: '1fr 132px', flex: 1 }}>
              <div class="axis-tune-left" style={{ justifyContent: 'flex-start', gap: '16px' }}>
                <div class="axis-cyan-readout" style={{ marginBottom: '2px', fontSize: '28px' }}>
                  {displayText}
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 66px)',
                    justifyContent: 'center',
                    gap: '12px 18px',
                  }}
                >
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                    <button key={d} type="button" class="axis-circle-key" onClick={() => pushDigit(d)}>
                      {d}
                    </button>
                  ))}
                  <div />
                  <button type="button" class="axis-circle-key" onClick={() => pushDigit('0')}>
                    0
                  </button>
                  <div />
                </div>
              </div>

              {/* Right Action Column */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <button
                  type="button"
                  class="axis-pill-btn"
                  style={{ height: '54px', fontSize: '20px' }}
                  onClick={() => setDigits((p) => p.slice(0, -1))}
                  title="Backspace"
                >
                  ⌫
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
                  style={{ height: '58px', marginTop: 'auto', fontSize: '18px', fontWeight: 600 }}
                  onClick={commitDigits}
                >
                  ↵ Enter
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
