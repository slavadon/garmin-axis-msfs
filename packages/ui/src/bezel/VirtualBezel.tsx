import type { AxisState, DisplayCommand, DisplayId, KnobRing, KnobSide } from '@axis/protocol';

export interface VirtualBezelProps {
  state: AxisState;
  displayId: DisplayId;
  onCommand: (cmd: DisplayCommand) => void;
}

export function VirtualBezel({ state, displayId, onCommand }: VirtualBezelProps) {
  const disp = state.displays[displayId];

  const turn = (side: KnobSide, ring: KnobRing, delta: number) => {
    onCommand({ type: 'BEZEL_KNOB_TURN', displayId, side, ring, delta });
  };

  const push = (side: KnobSide) => {
    onCommand({ type: 'BEZEL_KNOB_PUSH', displayId, side });
  };

  const handleWheel = (side: KnobSide, ring: KnobRing) => (e: WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 1 : -1;
    turn(side, ring, delta);
  };

  return (
    <footer class="axis-bezel" aria-label="Garmin AXIS Virtual Bezel">
      {/* Left Dual Concentric Knob */}
      <div class="axis-knob-group">
        <div class="axis-knob-ring" onWheel={handleWheel('LEFT', 'OUTER')} title="Scroll or tap outer ring">
          <button type="button" class="axis-knob-step" onClick={() => turn('LEFT', 'OUTER', -1)}>
            −
          </button>
          <span class="axis-knob-lbl">{disp.leftKnobHint.outer}</span>
          <button type="button" class="axis-knob-step" onClick={() => turn('LEFT', 'OUTER', 1)}>
            +
          </button>
        </div>

        <div class="axis-knob-ring" onWheel={handleWheel('LEFT', 'INNER')} title="Scroll or tap inner ring">
          <button type="button" class="axis-knob-step" onClick={() => turn('LEFT', 'INNER', -5)}>
            −
          </button>
          <span class="axis-knob-lbl">{disp.leftKnobHint.inner}</span>
          <button type="button" class="axis-knob-step" onClick={() => turn('LEFT', 'INNER', 5)}>
            +
          </button>
        </div>

        <button type="button" class="axis-knob-push" onClick={() => push('LEFT')}>
          {disp.leftKnobHint.push}
        </button>
      </div>

      {/* Center Bezel Softkeys */}
      <div class="axis-bezel-keys">
        <button
          type="button"
          class="axis-bezel-key"
          onClick={() => onCommand({ type: 'BEZEL_KEY', displayId, key: 'BACK' })}
          onContextMenu={(e) => {
            e.preventDefault();
            onCommand({ type: 'BEZEL_KEY', displayId, key: 'BACK', longPress: true });
          }}
          title="Tap: Back · Right-click: Split/Full Toggle"
        >
          BACK
        </button>
        <button
          type="button"
          class="axis-bezel-key"
          onClick={() => onCommand({ type: 'BEZEL_KEY', displayId, key: 'MENU' })}
        >
          MENU
        </button>
        <button
          type="button"
          class="axis-bezel-key emer"
          onClick={() => onCommand({ type: 'BEZEL_KEY', displayId, key: 'EMER' })}
        >
          EMER
        </button>
        <button
          type="button"
          class="axis-bezel-key"
          onClick={() => onCommand({ type: 'BEZEL_KEY', displayId, key: 'DIRECT_TO' })}
        >
          D→
        </button>
      </div>

      {/* Right Dual Concentric Knob */}
      <div class="axis-knob-group">
        <button type="button" class="axis-knob-push" onClick={() => push('RIGHT')}>
          {disp.rightKnobHint.push}
        </button>

        <div class="axis-knob-ring" onWheel={handleWheel('RIGHT', 'INNER')} title="Scroll or tap inner ring">
          <button type="button" class="axis-knob-step" onClick={() => turn('RIGHT', 'INNER', -5)}>
            −
          </button>
          <span class="axis-knob-lbl">{disp.rightKnobHint.inner}</span>
          <button type="button" class="axis-knob-step" onClick={() => turn('RIGHT', 'INNER', 5)}>
            +
          </button>
        </div>

        <div class="axis-knob-ring" onWheel={handleWheel('RIGHT', 'OUTER')} title="Scroll or tap outer ring">
          <button type="button" class="axis-knob-step" onClick={() => turn('RIGHT', 'OUTER', -1)}>
            −
          </button>
          <span class="axis-knob-lbl">{disp.rightKnobHint.outer}</span>
          <button type="button" class="axis-knob-step" onClick={() => turn('RIGHT', 'OUTER', 1)}>
            +
          </button>
        </div>
      </div>
    </footer>
  );
}
