import type { AxisState, DisplayCommand, DisplayId, KnobRing, KnobSide } from '@axis/protocol';

export interface VirtualBezelProps {
  state: AxisState;
  displayId: DisplayId;
  onCommand: (cmd: DisplayCommand) => void;
  onOpenDirectTo?: () => void;
  onOpenMfwMenu?: () => void;
}

export function VirtualBezel({ state, displayId, onCommand, onOpenDirectTo, onOpenMfwMenu }: VirtualBezelProps) {
  const disp = state.displays[displayId];

  const turn = (side: KnobSide, ring: KnobRing, delta: number) => {
    onCommand({ type: 'BEZEL_KNOB_TURN', displayId, side, ring, delta });
  };

  const push = (side: KnobSide) => {
    onCommand({ type: 'BEZEL_KNOB_PUSH', displayId, side });
  };

  const onDialWheel = (side: KnobSide) => (e: WheelEvent) => {
    e.preventDefault();
    const ring: KnobRing = e.shiftKey ? 'OUTER' : 'INNER';
    turn(side, ring, e.deltaY < 0 ? 1 : -1);
  };

  return (
    <footer class="axis-bezel-wrap" aria-label="Garmin AXIS GDU 116 Bezel">
      {/* LEFT SIDE: Left DCK + BACK + sensor + MENU + EMER */}
      <div class="axis-bezel-side">
        <div class="axis-dck-container">
          <div
            class="axis-dck-dial"
            onWheel={onDialWheel('LEFT')}
            title="Left DCK — Scroll: HDG, Shift+Scroll: ALT, Center Click: Sync HDG"
          >
            <button
              type="button"
              class="axis-dck-inner"
              onClick={() => push('LEFT')}
              title={`Push: ${disp.leftKnobHint.push}`}
            />
          </div>
          <div class="axis-dck-hints">
            <div class="axis-dck-hint-row">
              <button type="button" class="axis-mini-step" onClick={() => turn('LEFT', 'OUTER', -1)}>
                −
              </button>
              <span style={{ minWidth: '28px', textAlign: 'center' }}>{disp.leftKnobHint.outer}</span>
              <button type="button" class="axis-mini-step" onClick={() => turn('LEFT', 'OUTER', 1)}>
                +
              </button>
            </div>
            <div class="axis-dck-hint-row">
              <button type="button" class="axis-mini-step" onClick={() => turn('LEFT', 'INNER', -5)}>
                −
              </button>
              <span style={{ minWidth: '28px', textAlign: 'center' }}>{disp.leftKnobHint.inner}</span>
              <button type="button" class="axis-mini-step" onClick={() => turn('LEFT', 'INNER', 5)}>
                +
              </button>
            </div>
          </div>
        </div>

        <button
          type="button"
          class="axis-phys-key"
          onClick={() => onCommand({ type: 'BEZEL_KEY', displayId, key: 'BACK' })}
          onContextMenu={(e) => {
            e.preventDefault();
            onCommand({ type: 'BEZEL_KEY', displayId, key: 'BACK', longPress: true });
          }}
          title="Tap: Back · Right-click: Split/Full Toggle"
        >
          BACK
        </button>

        <div class="axis-sensor-dot" aria-hidden="true" />

        <button
          type="button"
          class="axis-phys-key"
          onClick={() => onCommand({ type: 'BEZEL_KEY', displayId, key: 'MENU' })}
        >
          MENU
        </button>

        <button
          type="button"
          class="axis-phys-key"
          onClick={() => onCommand({ type: 'BEZEL_KEY', displayId, key: 'EMER' })}
        >
          EMER
        </button>
      </div>

      {/* CENTER: Recessed USB-C Port (Exact GDU 116 Hardware) */}
      <div class="axis-usbc-port" aria-hidden="true" />

      {/* RIGHT SIDE: D-> + MENU + sensor + BACK + Right DCK */}
      <div class="axis-bezel-side">
        <button
          type="button"
          class="axis-phys-key"
          onClick={() => {
            if (onOpenDirectTo) {
              onOpenDirectTo();
            } else {
              onCommand({ type: 'BEZEL_KEY', displayId, key: 'DIRECT_TO' });
            }
          }}
          title="Direct-To"
        >
          <svg width="22" height="14" viewBox="0 0 24 14">
            <text x="2" y="11" fill="#ffffff" font-size="12" font-weight="800" font-family="sans-serif">
              D
            </text>
            <path d="M1 7 H19 M15 3 L20 7 L15 11" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>

        <button
          type="button"
          class="axis-phys-key"
          onClick={() => {
            if (onOpenMfwMenu) {
              onOpenMfwMenu();
            } else {
              onCommand({ type: 'BEZEL_KEY', displayId, key: 'MENU' });
            }
          }}
        >
          MENU
        </button>

        <div class="axis-sensor-dot" aria-hidden="true" />

        <button
          type="button"
          class="axis-phys-key"
          onClick={() => onCommand({ type: 'BEZEL_KEY', displayId, key: 'BACK' })}
          onContextMenu={(e) => {
            e.preventDefault();
            onCommand({ type: 'BEZEL_KEY', displayId, key: 'BACK', longPress: true });
          }}
        >
          BACK
        </button>

        <div class="axis-dck-container">
          <div class="axis-dck-hints">
            <div class="axis-dck-hint-row">
              <button type="button" class="axis-mini-step" onClick={() => turn('RIGHT', 'OUTER', -1)}>
                −
              </button>
              <span style={{ minWidth: '30px', textAlign: 'center' }}>{disp.rightKnobHint.outer}</span>
              <button type="button" class="axis-mini-step" onClick={() => turn('RIGHT', 'OUTER', 1)}>
                +
              </button>
            </div>
            <div class="axis-dck-hint-row">
              <button type="button" class="axis-mini-step" onClick={() => turn('RIGHT', 'INNER', -5)}>
                −
              </button>
              <span style={{ minWidth: '30px', textAlign: 'center' }}>{disp.rightKnobHint.inner}</span>
              <button type="button" class="axis-mini-step" onClick={() => turn('RIGHT', 'INNER', 5)}>
                +
              </button>
            </div>
          </div>

          <div
            class="axis-dck-dial"
            onWheel={onDialWheel('RIGHT')}
            title="Right DCK — Scroll: CRS, Shift+Scroll: BARO, Center Click: STD Baro"
          >
            <button
              type="button"
              class="axis-dck-inner"
              onClick={() => push('RIGHT')}
              title={`Push: ${disp.rightKnobHint.push}`}
            />
          </div>
        </div>
      </div>
    </footer>
  );
}
