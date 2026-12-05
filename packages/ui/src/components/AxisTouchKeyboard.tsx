import { useEffect, useRef } from 'preact/hooks';

export function GarminBackspaceIcon() {
  return (
    <svg width="30" height="20" viewBox="0 0 30 20" aria-hidden="true">
      <path
        d="M9 2 L2 10 L9 18 H28 V2 Z"
        fill="#ffffff"
        stroke="#000000"
        stroke-width="1"
        stroke-linejoin="round"
      />
      <path d="M14 6.5 L21 13.5 M21 6.5 L14 13.5" stroke="#181b20" stroke-width="2.4" stroke-linecap="round" />
    </svg>
  );
}

export function GarminEnterIcon() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1px' }}>
      <span style={{ fontSize: '12px', fontWeight: 600, color: '#ffffff', letterSpacing: '0.02em', lineHeight: 1 }}>
        Enter
      </span>
      <svg width="46" height="14" viewBox="0 0 46 14" aria-hidden="true">
        <path
          d="M42 2 V9 H10 M15 5 L8 9 L15 13"
          fill="none"
          stroke="#ffffff"
          stroke-width="2.2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </div>
  );
}

export interface AxisTouchKeyboardProps {
  value: string;
  onChange: (next: string) => void;
  onEnter: () => void;
  maxLength?: number;
  placeholder?: string;
  subText?: string;
  showSpace?: boolean;
  showFind?: boolean;
  onFind?: () => void;
  allowOnly?: RegExp;
  compact?: boolean;
}

/**
 * Authentic Garmin AXIS On-Screen Alphanumeric Touch Keyboard
 * Matches 017_top_xpdr__flight_id.png & 045_direct_to__wpt_picker.png 1:1.
 * Also accepts desktop physical keyboard typing transparently.
 */
export function AxisTouchKeyboard({
  value,
  onChange,
  onEnter,
  maxLength = 8,
  placeholder = '',
  subText,
  showSpace = false,
  showFind = false,
  onFind,
  allowOnly = /[A-Z0-9 ]/,
  compact = false,
}: AxisTouchKeyboardProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        onEnter();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        onChange(value.slice(0, -1));
      } else if (e.key.length === 1) {
        const ch = e.key.toUpperCase();
        if (allowOnly.test(ch) && value.length < maxLength) {
          e.preventDefault();
          onChange(value + ch);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [value, onChange, onEnter, maxLength, allowOnly]);

  const pushChar = (ch: string) => {
    if (value.length < maxLength) onChange(value + ch);
  };

  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
  const row1 = ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'];
  const row2 = ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'];
  const row3 = ['Z', 'X', 'C', 'V', 'B', 'N', 'M'];

  const keyH = compact ? '31px' : '37px';
  const keyFont = compact ? '14px' : '16.5px';
  const digitSize = compact ? '30px' : '35px';
  const slots = value.padEnd(Math.min(maxLength, 8), '_').split('');

  const keyBtnStyle = {
    height: keyH,
    minWidth: compact ? '28px' : '34px',
    flex: '1 1 0',
    maxWidth: compact ? '38px' : '44px',
    borderRadius: '6px',
    border: '1px solid #353a42',
    background: 'linear-gradient(180deg, #2d3138 0%, #17191d 100%)',
    color: '#ffffff',
    fontSize: keyFont,
    fontWeight: 500,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 0,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? '5px' : '7px', width: '100%' }}>
      {/* Top Readout Bar: Optional Find + Bright Cyan Highlighted Slot Readout + White Backspace */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        {showFind && (
          <button
            type="button"
            class="axis-pill-btn"
            style={{
              height: compact ? '40px' : '48px',
              minWidth: compact ? '54px' : '64px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
              padding: '3px 8px',
              fontSize: '12px',
            }}
            onClick={onFind}
          >
            <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
              <circle cx="7.5" cy="7.5" r="5" fill="none" stroke="#ffffff" stroke-width="2" />
              <line x1="11.5" y1="11.5" x2="16" y2="16" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" />
            </svg>
            <span>Find</span>
          </button>
        )}

        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              alignSelf: 'flex-start',
              background: '#00f0ff',
              color: '#000000',
              borderRadius: '3px',
              padding: compact ? '2px 8px' : '4px 10px',
              fontSize: compact ? '19px' : '23px',
              fontWeight: 700,
              letterSpacing: '0.09em',
              minHeight: compact ? '28px' : '34px',
              fontFamily: 'monospace',
            }}
          >
            {value.length > 0 ? (
              slots.map((ch, i) => (
                <span
                  key={i}
                  style={{
                    borderBottom: '2px solid #000000',
                    marginRight: '2px',
                    minWidth: compact ? '12px' : '15px',
                    textAlign: 'center',
                    opacity: ch === '_' ? 0.38 : 1,
                  }}
                >
                  {ch === '_' ? '\u00A0' : ch}
                </span>
              ))
            ) : (
              <span style={{ opacity: 0.72, fontSize: compact ? '14px' : '16px', letterSpacing: '0.02em', fontFamily: 'inherit' }}>
                {placeholder || slots.map(() => '_').join(' ')}
              </span>
            )}
          </div>
          {subText && (
            <div style={{ fontSize: '11.5px', color: '#cfd4dc', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {subText}
            </div>
          )}
        </div>

        <button
          type="button"
          class="axis-pill-btn"
          style={{
            height: compact ? '38px' : '46px',
            minWidth: compact ? '62px' : '78px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          onClick={() => onChange(value.slice(0, -1))}
          title="Backspace"
        >
          <GarminBackspaceIcon />
        </button>
      </div>

      {/* Circular Digit Row 1-0 (Exact 017_top_xpdr__flight_id.png & 045_direct_to__wpt_picker.png!) */}
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '3px' }}>
        {digits.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => pushChar(d)}
            style={{
              width: digitSize,
              height: digitSize,
              borderRadius: '50%',
              border: '1px solid #353a42',
              background: 'linear-gradient(180deg, #2d3138 0%, #17191d 100%)',
              color: '#ffffff',
              fontSize: keyFont,
              fontWeight: 500,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 0,
              flexShrink: 0,
            }}
          >
            {d}
          </button>
        ))}
      </div>

      {/* QWERTY Rows */}
      <div style={{ display: 'flex', justifyContent: 'center', gap: '3px' }}>
        {row1.map((ch) => (
          <button key={ch} type="button" style={keyBtnStyle} onClick={() => pushChar(ch)}>
            {ch}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', gap: '3px', padding: '0 14px' }}>
        {row2.map((ch) => (
          <button key={ch} type="button" style={keyBtnStyle} onClick={() => pushChar(ch)}>
            {ch}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', gap: '3px', padding: '0 34px' }}>
        {row3.map((ch) => (
          <button key={ch} type="button" style={keyBtnStyle} onClick={() => pushChar(ch)}>
            {ch}
          </button>
        ))}
      </div>

      {/* Bottom Row: Space (optional) + Cyan-Bordered Garmin Enter Key */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', marginTop: '2px' }}>
        {showSpace && (
          <button
            type="button"
            class="axis-pill-btn"
            style={{ flex: 1, height: compact ? '38px' : '44px', fontSize: '15px', fontWeight: 500 }}
            onClick={() => pushChar(' ')}
          >
            Space
          </button>
        )}
        <button
          type="button"
          class="axis-pill-btn cyan-outline"
          style={{
            width: compact ? '96px' : '118px',
            height: compact ? '38px' : '44px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          onClick={onEnter}
        >
          <GarminEnterIcon />
        </button>
      </div>
    </div>
  );
}

export interface AxisSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (next: number) => void;
  label?: string;
  unit?: string;
}

/**
 * Authentic Garmin AXIS Cyan Touch Slider (Exact 143_settings_brightness.png — ZERO native HTML range input!)
 */
export function AxisSlider({
  value,
  min,
  max,
  step = 1,
  onChange,
  label,
  unit = '%',
}: AxisSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(1, max - min)) * 100));

  const updateFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const raw = min + frac * (max - min);
    const snapped = Math.round(raw / step) * step;
    onChange(Math.max(min, Math.min(max, snapped)));
  };

  return (
    <div
      style={{
        borderRadius: '10px',
        border: '2px solid #00f0ff',
        background: 'linear-gradient(180deg, #25282e 0%, #17191e 100%)',
        padding: '10px 14px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        userSelect: 'none',
      }}
    >
      {label && (
        <div style={{ textAlign: 'center', fontSize: '15px', color: '#cfd4dc', fontWeight: 500 }}>
          {label}{' '}
          <strong style={{ color: '#00f0ff', fontSize: '20px', fontWeight: 600 }}>
            {value}
            {unit}
          </strong>
        </div>
      )}
      <div
        ref={trackRef}
        style={{
          position: 'relative',
          height: '24px',
          display: 'flex',
          alignItems: 'center',
          cursor: 'pointer',
          touchAction: 'none',
        }}
        onPointerDown={(e) => {
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
          updateFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (e.buttons > 0) updateFromClientX(e.clientX);
        }}
      >
        {/* Dark recessed slider rail */}
        <div
          style={{
            width: '100%',
            height: '9px',
            borderRadius: '5px',
            background: '#090b0e',
            border: '1px solid #353b44',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${pct}%`,
              height: '100%',
              background: 'linear-gradient(90deg, #00c4d6 0%, #00f4ff 100%)',
              borderRadius: '4px',
            }}
          />
        </div>
        {/* White-ringed circular Garmin thumb */}
        <div
          style={{
            position: 'absolute',
            left: `calc(${pct}% - 10px)`,
            width: '20px',
            height: '20px',
            borderRadius: '50%',
            background: '#323842',
            border: '2px solid #ffffff',
            boxShadow: '0 1px 5px rgba(0,0,0,0.8)',
            pointerEvents: 'none',
          }}
        />
      </div>
    </div>
  );
}
