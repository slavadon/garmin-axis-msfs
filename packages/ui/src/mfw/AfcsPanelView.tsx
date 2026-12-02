import type { AxisState, DisplayCommand } from '@axis/protocol';

export interface AfcsPanelViewProps {
  state: AxisState;
  onCommand: (cmd: DisplayCommand) => void;
}

/**
 * Authentic Garmin GMC 507 / GFC 500 AFCS Touch Controller inside the MFW.
 */
export function AfcsPanelView({ state, onCommand }: AfcsPanelViewProps) {
  const afcs = state.afcs;
  const bugs = state.bugs;

  const isLat = (m: string) => afcs.fdActive && (afcs.lateralActive === m || afcs.lateralArmed === m);
  const isVert = (m: string) => afcs.fdActive && (afcs.verticalActive === m || afcs.verticalArmed === m);

  const keyStyle = (active: boolean, armed = false, blue = false) => ({
    display: 'flex',
    flexDirection: 'column' as const,
    alignItems: 'center',
    justifyContent: 'center',
    gap: '3px',
    padding: '9px 6px',
    borderRadius: '8px',
    border: blue
      ? '1.5px solid #4db5ff'
      : active
        ? '1.5px solid #00ff00'
        : armed
          ? '1.5px solid #ffffff'
          : '1px solid #3c424c',
    background: blue
      ? 'linear-gradient(180deg, #1b78d6 0%, #0d4585 100%)'
      : active
        ? 'linear-gradient(180deg, #183a22 0%, #0d2113 100%)'
        : 'linear-gradient(180deg, #2b2f36 0%, #17191e 100%)',
    color: '#ffffff',
    fontWeight: 800,
    fontSize: '13px',
    cursor: 'pointer',
  });

  const ledDot = (active: boolean, armed = false) => (
    <span
      style={{
        width: '18px',
        height: '4px',
        borderRadius: '2px',
        background: active ? '#00ff00' : armed ? '#ffffff' : '#2a2e36',
        boxShadow: active ? '0 0 6px #00ff00' : 'none',
      }}
    />
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, minHeight: 0, overflowY: 'auto' }}>
      {/* Live FMA Preview Strip */}
      <div
        class="axis-card"
        style={{
          padding: '8px 10px',
          display: 'grid',
          gridTemplateColumns: '1fr 0.9fr 1.2fr',
          textAlign: 'center',
          alignItems: 'center',
          background: 'rgba(0, 22, 54, 0.85)',
          borderColor: afcs.apEngaged ? '#00ff00' : '#2c4266',
        }}
      >
        <div>
          <div style={{ fontSize: '15px', fontWeight: 800, color: afcs.fdActive ? '#00ff00' : '#8090a6' }}>
            {afcs.lateralActive}
          </div>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#ffffff', minHeight: '14px' }}>
            {afcs.lateralArmed ?? ''}
          </div>
        </div>

        <div style={{ borderLeft: '1px solid #16243a', borderRight: '1px solid #16243a' }}>
          <div style={{ fontSize: '16px', fontWeight: 900, color: afcs.apEngaged ? '#00ff00' : afcs.fdActive ? '#d8e0eb' : '#66758a' }}>
            {afcs.apEngaged ? (afcs.ydEngaged ? 'AP  YD' : 'AP') : afcs.fdActive ? 'FD' : 'STBY'}
          </div>
          <div style={{ fontSize: '10px', color: afcs.espActive || afcs.uspActive ? '#ffd000' : state.wtSync?.active ? '#00ff00' : '#8ea0b8', fontWeight: 700 }}>
            {afcs.uspActive
              ? 'USP'
              : afcs.espActive
                ? 'ESP'
                : state.config.afcsMode === 'axis_servos'
                  ? 'GSA 28 SERVOS'
                  : state.wtSync?.active
                    ? 'WT G1000 NXi SYNC'
                    : 'MSFS AP SYNC'}
          </div>
        </div>

        <div>
          <div style={{ fontSize: '15px', fontWeight: 800, color: afcs.fdActive ? '#00ff00' : '#8090a6' }}>
            {afcs.verticalActive} {afcs.verticalRefLabel ?? ''}
          </div>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#ffffff', minHeight: '14px' }}>
            {afcs.verticalArmed ?? ''}
          </div>
        </div>
      </div>

      {/* GMC 507 Faceplate Grid */}
      <div class="axis-card" style={{ padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: 'var(--axis-muted)', fontWeight: 700 }}>
          <span>GARMIN GFC 500 / GMC 507</span>
          <span>FD PITCH {afcs.fdPitchDeg.toFixed(1)}° · BANK {afcs.fdBankDeg.toFixed(1)}°</span>
        </div>

        {/* Row 1: Lateral + Master + Vertical */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '7px' }}>
          <button
            type="button"
            style={keyStyle(afcs.fdActive && afcs.lateralActive === 'HDG')}
            onClick={() => onCommand({ type: 'AFCS_SELECT_LATERAL', mode: 'HDG' })}
          >
            {ledDot(afcs.fdActive && afcs.lateralActive === 'HDG')}
            <span>HDG</span>
          </button>
          <button
            type="button"
            style={keyStyle(afcs.fdActive && afcs.lateralActive === 'TRK')}
            onClick={() => onCommand({ type: 'AFCS_SELECT_LATERAL', mode: 'TRK' })}
          >
            {ledDot(afcs.fdActive && afcs.lateralActive === 'TRK')}
            <span>TRK</span>
          </button>
          <button
            type="button"
            style={keyStyle(
              afcs.fdActive && (afcs.lateralActive === 'GPS' || afcs.lateralActive === 'VOR' || afcs.lateralActive === 'LOC'),
              afcs.lateralArmed !== null
            )}
            onClick={() => onCommand({ type: 'AFCS_SELECT_LATERAL', mode: 'NAV' })}
          >
            {ledDot(
              afcs.fdActive && (afcs.lateralActive === 'GPS' || afcs.lateralActive === 'VOR' || afcs.lateralActive === 'LOC'),
              afcs.lateralArmed !== null
            )}
            <span>NAV</span>
          </button>
          <button
            type="button"
            style={keyStyle(afcs.verticalActive === 'GP' || afcs.verticalActive === 'GS', afcs.apprArmed)}
            onClick={() => onCommand({ type: 'AFCS_TOGGLE_APR' })}
          >
            {ledDot(afcs.verticalActive === 'GP' || afcs.verticalActive === 'GS', afcs.apprArmed)}
            <span>APR</span>
          </button>
        </div>

        {/* Row 2: AP / YD / FD / Blue LVL */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '7px' }}>
          <button
            type="button"
            style={keyStyle(afcs.apEngaged)}
            onClick={() => onCommand({ type: 'AFCS_TOGGLE_AP' })}
          >
            {ledDot(afcs.apEngaged)}
            <span>AP</span>
          </button>
          <button
            type="button"
            style={keyStyle(afcs.ydEngaged)}
            onClick={() => onCommand({ type: 'AFCS_TOGGLE_YD' })}
          >
            {ledDot(afcs.ydEngaged)}
            <span>YD</span>
          </button>
          <button
            type="button"
            style={keyStyle(afcs.fdActive)}
            onClick={() => onCommand({ type: 'AFCS_TOGGLE_FD' })}
          >
            {ledDot(afcs.fdActive)}
            <span>FD</span>
          </button>
          <button
            type="button"
            style={keyStyle(afcs.lateralActive === 'LVL', false, true)}
            onClick={() => onCommand({ type: 'AFCS_PRESS_LVL' })}
            title="Wings-Level & 0 FPM Recovery"
          >
            <span style={{ fontSize: '10px', color: '#cfe8ff' }}>LEVEL</span>
            <span>LVL</span>
          </button>
        </div>

        {/* Row 3: Vertical Modes + TO/GA */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '6px' }}>
          <button
            type="button"
            style={keyStyle(afcs.fdActive && afcs.verticalActive === 'VS')}
            onClick={() => onCommand({ type: 'AFCS_SELECT_VERTICAL', mode: 'VS' })}
          >
            {ledDot(afcs.fdActive && afcs.verticalActive === 'VS')}
            <span>VS</span>
          </button>
          <button
            type="button"
            style={keyStyle(afcs.fdActive && afcs.verticalActive === 'IAS')}
            onClick={() => onCommand({ type: 'AFCS_SELECT_VERTICAL', mode: 'IAS' })}
          >
            {ledDot(afcs.fdActive && afcs.verticalActive === 'IAS')}
            <span>IAS</span>
          </button>
          <button
            type="button"
            style={keyStyle(afcs.fdActive && (afcs.verticalActive === 'ALT' || afcs.verticalActive === 'ALTS'))}
            onClick={() => onCommand({ type: 'AFCS_SELECT_VERTICAL', mode: 'ALT' })}
          >
            {ledDot(afcs.fdActive && (afcs.verticalActive === 'ALT' || afcs.verticalActive === 'ALTS'))}
            <span>ALT</span>
          </button>
          <button
            type="button"
            style={keyStyle(afcs.verticalActive === 'VPTH', afcs.vnavArmed)}
            onClick={() => onCommand({ type: 'AFCS_TOGGLE_VNAV' })}
          >
            {ledDot(afcs.verticalActive === 'VPTH', afcs.vnavArmed)}
            <span>VNAV</span>
          </button>
          <button
            type="button"
            style={keyStyle(isLat('TO') || isLat('GA') || isVert('TO') || isVert('GA'))}
            onClick={() => onCommand({ type: 'AFCS_PRESS_TOGA' })}
          >
            {ledDot(afcs.verticalActive === 'TO' || afcs.verticalActive === 'GA')}
            <span>TO/GA</span>
          </button>
        </div>
      </div>

      {/* GMC 507 Thumbwheel + Quick Bug Steppers */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
        <div class="axis-card" style={{ padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ fontSize: '10.5px', color: 'var(--axis-muted)', fontWeight: 700 }}>
            NOSE WHEEL ({afcs.verticalActive === 'IAS' ? `${Math.round(bugs.selectedIasKt)} KT` : `${bugs.selectedVsFpm >= 0 ? '+' : ''}${bugs.selectedVsFpm} FPM`})
          </div>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              class="axis-pill-btn cyan-outline"
              style={{ flex: 1 }}
              onClick={() => onCommand({ type: 'AFCS_WHEEL_STEP', delta: 1 })}
            >
              ▲ UP
            </button>
            <button
              type="button"
              class="axis-pill-btn cyan-outline"
              style={{ flex: 1 }}
              onClick={() => onCommand({ type: 'AFCS_WHEEL_STEP', delta: -1 })}
            >
              ▼ DN
            </button>
          </div>
        </div>

        <div class="axis-card" style={{ padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ fontSize: '10.5px', color: 'var(--axis-muted)', fontWeight: 700 }}>
            ALT SEL ({bugs.selectedAltitudeFt} FT) · HDG ({String(bugs.selectedHeadingDeg).padStart(3, '0')}°)
          </div>
          <div style={{ display: 'flex', gap: '5px' }}>
            <button
              type="button"
              class="axis-pill-btn"
              style={{ flex: 1, padding: '5px' }}
              onClick={() => onCommand({ type: 'BUG_SET_ALT', altitudeFt: bugs.selectedAltitudeFt - 500 })}
            >
              −500
            </button>
            <button
              type="button"
              class="axis-pill-btn"
              style={{ flex: 1, padding: '5px' }}
              onClick={() => onCommand({ type: 'BUG_SET_ALT', altitudeFt: bugs.selectedAltitudeFt + 500 })}
            >
              +500
            </button>
            <button
              type="button"
              class="axis-pill-btn cyan-outline"
              style={{ flex: 1, padding: '5px' }}
              onClick={() => onCommand({ type: 'BUG_SYNC_HDG' })}
            >
              SYNC
            </button>
          </div>
        </div>
      </div>

      {/* Servo Integration Mode Selector */}
      <div class="axis-card" style={{ padding: '8px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <span style={{ fontSize: '11px', color: 'var(--axis-muted)', fontWeight: 700 }}>SERVO COUPLING</span>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            class={`axis-pill-btn ${state.config.afcsMode === 'axis_servos' ? 'selected' : ''}`}
            style={{ padding: '4px 10px', fontSize: '11px' }}
            onClick={() => onCommand({ type: 'AFCS_SET_MODE', afcsMode: 'axis_servos' })}
          >
            AXIS GSA 28 (50Hz)
          </button>
          <button
            type="button"
            class={`axis-pill-btn ${state.config.afcsMode === 'msfs_ap_sync' ? 'selected' : ''}`}
            style={{ padding: '4px 10px', fontSize: '11px' }}
            onClick={() => onCommand({ type: 'AFCS_SET_MODE', afcsMode: 'msfs_ap_sync' })}
          >
            MSFS AP Sync
          </button>
        </div>
      </div>

      {/* Garmin GFC 500 Envelope Protection (ESP / USP) & Quick Bug Sync */}
      {(() => {
        const t = state.telemetry;
        const absBank = Math.abs(t.bankDeg);
        const bankPct = Math.min(100, Math.round((absBank / 45) * 100));
        const pitchMarginPct = Math.min(100, Math.round((Math.max(0, t.pitchDeg > 0 ? t.pitchDeg / 20 : -t.pitchDeg / 15)) * 100));
        const stallMarginKt = Math.round(t.iasKt - state.airframe.vSpeeds.vs1);
        const roundedAlt = Math.max(0, Math.round(t.indicatedAltFt / 100) * 100);
        return (
          <div class="axis-card" style={{ padding: '10px', display: 'flex', flexDirection: 'column', gap: '9px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '11px', color: 'var(--axis-muted)', fontWeight: 700 }}>
                ENVELOPE PROTECTION (ESP™ / USP)
              </span>
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 7px',
                    borderRadius: '4px',
                    background: afcs.espActive ? '#3a2d00' : '#14261a',
                    border: `1px solid ${afcs.espActive ? '#ffd000' : '#2e6e3e'}`,
                    color: afcs.espActive ? '#ffd000' : '#3fe64a',
                  }}
                >
                  ESP {afcs.espActive ? 'ACTIVE' : t.onGround ? 'GND STBY' : 'ARMED'}
                </span>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 7px',
                    borderRadius: '4px',
                    background: afcs.uspActive ? '#3a1414' : '#14261a',
                    border: `1px solid ${afcs.uspActive ? '#ff4d4d' : '#2e6e3e'}`,
                    color: afcs.uspActive ? '#ff6b6b' : '#3fe64a',
                  }}
                >
                  USP {afcs.uspActive ? 'ACTIVE' : 'ARMED'}
                </span>
              </div>
            </div>

            {/* Live Roll & Pitch Envelope Meters */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div style={{ background: '#14171c', border: '1px solid #2b303a', borderRadius: '6px', padding: '7px 9px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', marginBottom: '4px' }}>
                  <span style={{ color: '#9ea5b0' }}>Roll Limit (±45°)</span>
                  <span style={{ color: absBank >= 35 ? '#ffd000' : '#ffffff', fontWeight: 700 }}>
                    {t.bankDeg >= 0 ? 'R ' : 'L '}
                    {absBank.toFixed(1)}°
                  </span>
                </div>
                <div style={{ height: '6px', background: '#222730', borderRadius: '3px', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${bankPct}%`,
                      height: '100%',
                      background: absBank >= 40 ? '#ff3b30' : absBank >= 30 ? '#ffd000' : '#00e5ff',
                    }}
                  />
                </div>
              </div>

              <div style={{ background: '#14171c', border: '1px solid #2b303a', borderRadius: '6px', padding: '7px 9px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', marginBottom: '4px' }}>
                  <span style={{ color: '#9ea5b0' }}>Pitch (+20°/−15°)</span>
                  <span style={{ color: pitchMarginPct >= 75 ? '#ffd000' : '#ffffff', fontWeight: 700 }}>
                    {t.pitchDeg >= 0 ? '+' : ''}
                    {t.pitchDeg.toFixed(1)}°
                  </span>
                </div>
                <div style={{ height: '6px', background: '#222730', borderRadius: '3px', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${pitchMarginPct}%`,
                      height: '100%',
                      background: pitchMarginPct >= 90 ? '#ff3b30' : pitchMarginPct >= 70 ? '#ffd000' : '#00e5ff',
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Quick Flight Director Reference & Sync Row */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', fontSize: '12px' }}>
              <span style={{ color: '#cfd4dc' }}>
                CDI <strong style={{ color: state.cdiSource === 'GPS' ? '#f265ff' : '#3fe64a' }}>{state.cdiSource}</strong> ·{' '}
                Stall Margin <strong style={{ color: stallMarginKt < 12 ? '#ffd000' : '#ffffff' }}>{stallMarginKt >= 0 ? `+${stallMarginKt}` : stallMarginKt} KT</strong>
              </span>
              <button
                type="button"
                class="axis-pill-btn cyan-outline"
                style={{ padding: '4px 10px', fontSize: '11.5px' }}
                onClick={() => onCommand({ type: 'BUG_SET_ALT', altitudeFt: roundedAlt })}
                title="Sync Selected Altitude to Current Altitude"
              >
                SYNC ALT ({roundedAlt} FT)
              </button>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
