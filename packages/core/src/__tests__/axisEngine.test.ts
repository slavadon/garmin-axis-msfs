import { describe, expect, it, vi } from 'vitest';
import { createDefaultConfig, createInitialTelemetry } from '@axis/protocol';
import { AIRFRAME_PROFILES, AxisEngine } from '../index.js';

describe('AxisEngine', () => {
  it('initializes with C172 single 116NC split-screen defaults', () => {
    const engine = new AxisEngine();
    const state = engine.getState();

    expect(state.config.topology).toBe('single_116nc');
    expect(state.airframe.id).toBe('c172_g1000');
    expect(state.airframe.cylinders).toBe(4);
    expect(state.airframe.hasManifoldPressure).toBe(false);
    expect(state.displays.GDU1.splitScreen).toBe(true);
    expect(state.bugs.selectedIasKt).toBe(AIRFRAME_PROFILES.c172_g1000.vSpeeds.vy);
  });

  it('supports C182T 6-cylinder manifold pressure profile', () => {
    const engine = new AxisEngine({
      config: createDefaultConfig('dual_pfd_mfd', 'c182t_g1000'),
    });
    const state = engine.getState();

    expect(state.airframe.cylinders).toBe(6);
    expect(state.airframe.hasManifoldPressure).toBe(true);
    expect(state.airframe.vSpeeds.vg).toBe(76);
    expect(state.displays.GDU1.splitScreen).toBe(false);
    expect(state.displays.GDU2.role).toBe('MFD1');
  });

  it('handles PFD Dual Concentric Knob turns and push sync', () => {
    const onSimWrite = vi.fn();
    const engine = new AxisEngine({ onSimWrite });
    const telem = createInitialTelemetry('c172_g1000');
    telem.simConnected = true;
    telem.headingMagDeg = 274.2;
    engine.ingestTelemetry(telem);

    // Left outer adjusts selected altitude by 100ft per detent
    engine.applyCommand({
      type: 'BEZEL_KNOB_TURN',
      displayId: 'GDU1',
      side: 'LEFT',
      ring: 'OUTER',
      delta: 5,
    });
    expect(engine.getState().bugs.selectedAltitudeFt).toBe(4000);

    // Left inner adjusts heading bug by 1 deg per detent
    engine.applyCommand({
      type: 'BEZEL_KNOB_TURN',
      displayId: 'GDU1',
      side: 'LEFT',
      ring: 'INNER',
      delta: -10,
    });
    expect(engine.getState().bugs.selectedHeadingDeg).toBe(350);

    // Left push syncs heading bug to current magnetic heading
    engine.applyCommand({ type: 'BEZEL_KNOB_PUSH', displayId: 'GDU1', side: 'LEFT' });
    expect(engine.getState().bugs.selectedHeadingDeg).toBe(274);

    // Right push toggles STD baro (29.92)
    engine.applyCommand({ type: 'BEZEL_KNOB_PUSH', displayId: 'GDU1', side: 'RIGHT' });
    expect(engine.getState().bugs.baroStd).toBe(true);
    expect(engine.getState().bugs.baroInHg).toBe(29.92);

    expect(onSimWrite).toHaveBeenCalledWith({ type: 'ALT_BUG_SET', altitudeFt: 4000 });
    expect(onSimWrite).toHaveBeenCalledWith({ type: 'HDG_BUG_SET', headingDeg: 274 });
  });

  it('swaps COM1 active/standby and emits SimConnect write event', () => {
    const onSimWrite = vi.fn();
    const engine = new AxisEngine({ onSimWrite });
    const beforeActive = engine.getState().telemetry.radios.com1ActiveKhz;
    const beforeStandby = engine.getState().telemetry.radios.com1StandbyKhz;

    engine.applyCommand({ type: 'COM_SWAP', radio: 1 });
    expect(engine.getState().telemetry.radios.com1ActiveKhz).toBe(beforeStandby);
    expect(engine.getState().telemetry.radios.com1StandbyKhz).toBe(beforeActive);
    expect(onSimWrite).toHaveBeenCalledWith({ type: 'COM_SWAP', radio: 1 });
  });

  it('activates Reversionary Mode on GDU2 when GDU1 disconnects in dual topology', () => {
    const engine = new AxisEngine({
      config: createDefaultConfig('dual_pfd_mfd', 'c172_g1000'),
    });

    engine.setDisplayClientCount('GDU1', 1);
    engine.setDisplayClientCount('GDU2', 1);
    expect(engine.getState().displays.GDU2.reversionary).toBe(false);

    // Simulate GDU1 failure/disconnect
    engine.setDisplayClientCount('GDU1', 0);
    expect(engine.getState().displays.GDU2.reversionary).toBe(true);
    expect(engine.getState().displays.GDU2.splitScreen).toBe(true);
  });

  it('triggers and acknowledges engine CAS alerts', () => {
    const engine = new AxisEngine();
    const telem = createInitialTelemetry('c172_g1000');
    telem.simConnected = true;
    telem.engine.rpm = 2400;
    telem.engine.oilPressPsi = 12; // below 20 psi redline
    telem.engine.busVolts = 28.0;

    const changed = engine.ingestTelemetry(telem);
    expect(changed).toBe(true);
    expect(engine.getState().alerts).toHaveLength(1);
    expect(engine.getState().alerts[0].id).toBe('OIL_PRESS_LOW');
    expect(engine.getState().alerts[0].acknowledged).toBe(false);

    engine.applyCommand({ type: 'ALERT_ACK_ALL' });
    expect(engine.getState().alerts[0].acknowledged).toBe(true);
  });

  it('latches active ALT hold reference altitude when preselector is lowered for VNAV descent and suppresses ALTS under active GP', () => {
    const engine = new AxisEngine();
    engine.applyCommand({ type: 'AFCS_SET_MODE', afcsMode: 'msfs_ap_sync' });
    engine.setWtG1000Status(true, 'mfd', 824);

    const telem = createInitialTelemetry('c172_g1000');
    telem.simConnected = true;
    telem.onGround = false;
    telem.indicatedAltFt = 3005;
    telem.simAp = {
      apMaster: true,
      fdActive: true,
      ydActive: false,
      fdPitchDeg: 1,
      fdBankDeg: 0,
      hdgLock: false,
      navLock: true,
      aprLock: false,
      altLock: true,
      vsLock: false,
      flcLock: false,
      wingLeveler: false,
      backcourse: false,
      selectedHdgDeg: 138,
      selectedAltFt: 3000,
      selectedVsFpm: 0,
      selectedIasKt: 83,
      gpsDrivesNav1: true,
    };

    engine.ingestWtFma({
      lateralActive: 'GPS',
      lateralArmed: null,
      verticalActive: 'ALT',
      verticalArmed: null,
      verticalApproachArmed: null,
      vnavArmed: false,
      apprArmed: false,
      cdiSource: 'GPS',
    });
    engine.ingestTelemetry(telem);
    expect(engine.getState().afcs.verticalRefLabel).toBe('3000FT');

    // Pilot dials preselector down to 2000 FT before TOD and arms VPTH: active ALT hold must still display 3000FT!
    telem.simAp.selectedAltFt = 2000;
    engine.ingestWtFma({
      lateralActive: 'GPS',
      lateralArmed: null,
      verticalActive: 'ALT',
      verticalArmed: 'VPTH',
      verticalApproachArmed: null,
      vnavArmed: true,
      apprArmed: false,
      cdiSource: 'GPS',
    });
    engine.ingestTelemetry(telem);
    expect(engine.getState().afcs.verticalRefLabel).toBe('3000FT');
    expect(engine.getState().afcs.verticalArmed).toBe('VPTH');

    // On LPV final approach with GP active, ALTS must be suppressed even if WT reports verticalArmed = 'ALTS'
    telem.indicatedAltFt = 1460;
    engine.ingestWtFma({
      lateralActive: 'GPS',
      lateralArmed: null,
      verticalActive: 'GP',
      verticalArmed: 'ALTS',
      verticalApproachArmed: null,
      vnavArmed: true,
      apprArmed: true,
      cdiSource: 'GPS',
    });
    engine.ingestTelemetry(telem);
    expect(engine.getState().afcs.verticalActive).toBe('GP');
    expect(engine.getState().afcs.verticalArmed).toBeNull();
  });
});
