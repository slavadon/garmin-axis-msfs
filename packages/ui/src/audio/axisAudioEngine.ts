import type { AxisState } from '@axis/protocol';
import type { WorldSnapshot } from '../world/worldDataStore.js';

export interface AxisAudioSettings {
  enabled: boolean;
  volumePct: number;
  voiceCallouts: boolean;
  inhibitTaws: boolean;
  inhibitTraffic: boolean;
  inhibitMinimums: boolean;
  inhibitAltAlert: boolean;
}

export const DEFAULT_AXIS_AUDIO_SETTINGS: AxisAudioSettings = {
  enabled: true,
  volumePct: 75,
  voiceCallouts: true,
  inhibitTaws: false,
  inhibitTraffic: false,
  inhibitMinimums: false,
  inhibitAltAlert: false,
};

export type AuralEventType =
  | 'ALT_APPROACH'
  | 'ALT_DEVIATION'
  | 'MINIMUMS'
  | 'FIVE_HUNDRED'
  | 'AP_DISCONNECT'
  | 'TRAFFIC'
  | 'TAWS_CAUTION'
  | 'TAWS_WARNING'
  | 'STALL'
  | 'OVERSPEED'
  | 'TEST';

export interface AuralEvent {
  type: AuralEventType;
  phrase: string | null;
  priority: number; // higher = more urgent
  timestampMs: number;
}

const STORAGE_KEY = 'axis_audio_settings_v1';

export function loadAudioSettings(): AxisAudioSettings {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(STORAGE_KEY) : null;
    if (!raw) return { ...DEFAULT_AXIS_AUDIO_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AxisAudioSettings>;
    return {
      enabled: parsed.enabled !== false,
      volumePct:
        typeof parsed.volumePct === 'number' && Number.isFinite(parsed.volumePct)
          ? Math.max(0, Math.min(100, Math.round(parsed.volumePct)))
          : DEFAULT_AXIS_AUDIO_SETTINGS.volumePct,
      voiceCallouts: parsed.voiceCallouts !== false,
      inhibitTaws: Boolean(parsed.inhibitTaws),
      inhibitTraffic: Boolean(parsed.inhibitTraffic),
      inhibitMinimums: Boolean(parsed.inhibitMinimums),
      inhibitAltAlert: Boolean(parsed.inhibitAltAlert),
    };
  } catch {
    return { ...DEFAULT_AXIS_AUDIO_SETTINGS };
  }
}

export function saveAudioSettings(settings: AxisAudioSettings): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(settings));
    }
  } catch {
    // Ignore storage errors in Coherent GT / private browsing
  }
}

/**
 * Pure Web Audio API + SpeechSynthesis player for Garmin AXIS cockpit chimes & voice callouts.
 * Safely no-ops in environments without Web Audio (Node tests, headless Coherent GT).
 */
class WebAudioAuralPlayer {
  private ctx: AudioContext | null = null;
  private preferredVoice: SpeechSynthesisVoice | null = null;
  private voicesLoaded = false;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      if (!this.ctx) {
        this.ctx = new AudioCtor();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    } catch {
      // AudioContext unavailable
    }
    this.ensureVoice();
  }

  private ensureVoice(): void {
    if (this.voicesLoaded || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0) {
        this.voicesLoaded = true;
        // Prefer crisp en-US neutral/female cockpit callout voice (Garmin AXIS / TAWS style)
        this.preferredVoice =
          voices.find((v) => /en-US/i.test(v.lang) && /Zira|Samantha|Google US English|Aria/i.test(v.name)) ??
          voices.find((v) => /en-US/i.test(v.lang)) ??
          voices.find((v) => /^en/i.test(v.lang)) ??
          null;
      }
    } catch {
      // ignore
    }
  }

  private scheduleTone(
    freqHz: number,
    startOffsetSec: number,
    durationSec: number,
    gainLevel: number,
    wave: OscillatorType = 'sine',
    freqEndHz?: number
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + startOffsetSec;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freqHz, now);
    if (freqEndHz !== undefined) {
      osc.frequency.linearRampToValueAtTime(freqEndHz, now + durationSec);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainLevel, now + 0.012);
    gain.gain.setValueAtTime(gainLevel, Math.max(now + 0.015, now + durationSec - 0.025));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  private speak(phrase: string, volume: number, urgent: boolean): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      this.ensureVoice();
      if (urgent) {
        window.speechSynthesis.cancel();
      }
      const u = new SpeechSynthesisUtterance(phrase);
      if (this.preferredVoice) u.voice = this.preferredVoice;
      u.lang = 'en-US';
      u.rate = urgent ? 1.12 : 1.04;
      u.pitch = urgent ? 1.05 : 1.0;
      u.volume = Math.max(0, Math.min(1, volume));
      window.speechSynthesis.speak(u);
    } catch {
      // SpeechSynthesis unavailable
    }
  }

  public play(ev: AuralEvent, settings: AxisAudioSettings): void {
    const vol = Math.max(0, Math.min(1, settings.volumePct / 100));
    if (vol <= 0.01) return;
    const gain = 0.22 * vol;

    if (!this.ctx) {
      this.unlock();
    } else if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    switch (ev.type) {
      case 'ALT_APPROACH':
        // Garmin classic two-tone C-chime (1000 Hz -> 800 Hz)
        this.scheduleTone(1000, 0.0, 0.16, gain * 0.85, 'sine');
        this.scheduleTone(800, 0.17, 0.24, gain * 0.85, 'sine');
        break;
      case 'ALT_DEVIATION':
        // Double alert chime for 200 ft deviation
        this.scheduleTone(880, 0.0, 0.14, gain * 0.95, 'triangle');
        this.scheduleTone(1175, 0.15, 0.18, gain * 0.95, 'triangle');
        this.scheduleTone(880, 0.36, 0.14, gain * 0.95, 'triangle');
        break;
      case 'MINIMUMS':
      case 'TEST':
        // Crisp Garmin minimums attention chime before voice
        this.scheduleTone(1046, 0.0, 0.12, gain * 0.8, 'sine');
        this.scheduleTone(1318, 0.13, 0.15, gain * 0.8, 'sine');
        break;
      case 'FIVE_HUNDRED':
        this.scheduleTone(932, 0.0, 0.11, gain * 0.65, 'sine');
        break;
      case 'AP_DISCONNECT':
        // Authentic GFC 500 3-tone descending disconnect cadence
        this.scheduleTone(1200, 0.0, 0.13, gain * 1.0, 'square');
        this.scheduleTone(900, 0.15, 0.13, gain * 1.0, 'square');
        this.scheduleTone(700, 0.3, 0.18, gain * 1.0, 'square');
        break;
      case 'TRAFFIC':
        // TAS/ADS-B attention tone
        this.scheduleTone(1100, 0.0, 0.12, gain * 0.9, 'triangle');
        this.scheduleTone(1100, 0.16, 0.12, gain * 0.9, 'triangle');
        break;
      case 'TAWS_CAUTION':
        this.scheduleTone(900, 0.0, 0.16, gain * 1.0, 'sawtooth');
        this.scheduleTone(720, 0.18, 0.16, gain * 1.0, 'sawtooth');
        break;
      case 'TAWS_WARNING':
        // Urgent rising whoop-whoop before "Terrain, Pull Up"
        this.scheduleTone(520, 0.0, 0.22, gain * 1.15, 'sawtooth', 1280);
        this.scheduleTone(520, 0.25, 0.22, gain * 1.15, 'sawtooth', 1280);
        break;
      case 'STALL':
        // Continuous pulsed stall reed horn
        this.scheduleTone(1420, 0.0, 0.16, gain * 1.1, 'sawtooth');
        this.scheduleTone(1420, 0.2, 0.16, gain * 1.1, 'sawtooth');
        this.scheduleTone(1420, 0.4, 0.16, gain * 1.1, 'sawtooth');
        break;
      case 'OVERSPEED':
        // Rapid overspeed clacker
        for (let i = 0; i < 5; i++) {
          this.scheduleTone(1850, i * 0.085, 0.045, gain * 1.0, 'square');
        }
        break;
    }

    if (ev.phrase && settings.voiceCallouts) {
      this.speak(ev.phrase, vol, ev.priority >= 80);
    }
  }
}

/**
 * Stateful Garmin AXIS Cockpit Aural Alert & Voice Callout Engine.
 * Evaluates live telemetry, AFCS transitions, BARO minimums, 500-ft AGL callouts,
 * altitude alerter capture/deviation, ADS-B traffic advisories, TAWS-B terrain alerts,
 * and stall/overspeed protections with exact Garmin hysteresis & inhibit controls.
 */
export class AxisAudioAlertEngine {
  private settings: AxisAudioSettings;
  private readonly player = new WebAudioAuralPlayer();
  private readonly sink?: (ev: AuralEvent) => void;

  private initialized = false;
  private prevApEngaged = false;

  // Altitude alerter state
  private lastSelAltFt: number | null = null;
  private altArmedApproach = false;
  private altApproachFired = false;
  private altCaptured = false;
  private lastAltDevMs = -Infinity;

  // BARO Minimums hysteresis (Garmin 190-03123-01: arm >= MIN+150, fire <= MIN, reset > MIN+50)
  private lastMinFt: number | null = null;
  private minArmed = false;
  private minFired = false;

  // 500-ft AGL callout hysteresis (arm >= 700 AGL, fire <= 500 AGL)
  private fiveHundredArmed = false;
  private fiveHundredFired = false;

  // Cooldowns (ms)
  private lastTrafficMs = -Infinity;
  private lastTawsWarnMs = -Infinity;
  private lastTawsCautMs = -Infinity;
  private lastStallMs = -Infinity;
  private lastOverspeedMs = -Infinity;

  constructor(settings: AxisAudioSettings = DEFAULT_AXIS_AUDIO_SETTINGS, sink?: (ev: AuralEvent) => void) {
    this.settings = { ...settings };
    this.sink = sink;
  }

  public unlock(): void {
    this.player.unlock();
  }

  public setSettings(next: AxisAudioSettings): void {
    this.settings = { ...next };
  }

  public getSettings(): AxisAudioSettings {
    return { ...this.settings };
  }

  public testCallout(nowMs = Date.now()): AuralEvent {
    const ev: AuralEvent = {
      type: 'TEST',
      phrase: 'Minimums, Minimums',
      priority: 50,
      timestampMs: nowMs,
    };
    this.emit(ev, true);
    return ev;
  }

  private emit(ev: AuralEvent, force = false): void {
    if (!force && !this.settings.enabled) return;
    if (this.sink) {
      this.sink(ev);
    } else {
      this.player.play(ev, this.settings);
    }
  }

  public update(state: AxisState, world: WorldSnapshot, nowMs = state.serverTimeMs || Date.now()): AuralEvent[] {
    const fired: AuralEvent[] = [];
    const t = state.telemetry;
    const afcs = state.afcs;
    const bugs = state.bugs;
    const vs = state.airframe.vSpeeds;
    const airborne = !t.onGround && t.iasKt > 22;

    if (!this.initialized) {
      this.initialized = true;
      this.prevApEngaged = afcs.apEngaged;
      this.lastSelAltFt = bugs.selectedAltitudeFt;
      const initDelta = Math.abs(t.indicatedAltFt - bugs.selectedAltitudeFt);
      this.altArmedApproach = initDelta > 1000;
      this.altCaptured = initDelta <= 200;
      this.lastMinFt = bugs.minimumsFt;
      if (bugs.minimumsFt !== null && airborne && t.indicatedAltFt >= bugs.minimumsFt + 150) {
        this.minArmed = true;
      }
      if (airborne && t.radarAltFt >= 700) {
        this.fiveHundredArmed = true;
      }
      return fired;
    }

    const push = (type: AuralEventType, phrase: string | null, priority: number) => {
      const ev: AuralEvent = { type, phrase, priority, timestampMs: nowMs };
      fired.push(ev);
      this.emit(ev);
    };

    // 1. Autopilot Disconnect (highest immediate pilot awareness transition)
    if (this.prevApEngaged && !afcs.apEngaged && (airborne || t.groundSpeedKt > 25)) {
      push('AP_DISCONNECT', 'Autopilot', 95);
    }
    this.prevApEngaged = afcs.apEngaged;

    // 2. Stall / Overspeed Warning (airborne only)
    const flapsPct = t.controls.flapsPct ?? 0;
    if (airborne) {
      const stallRef = flapsPct >= 30 ? vs.vs0 : vs.vs1;
      const isStall = t.iasKt < stallRef * 1.03;
      if (isStall && nowMs - this.lastStallMs >= 3500) {
        this.lastStallMs = nowMs;
        push('STALL', 'Stall, Stall', 100);
      } else if (t.iasKt > vs.vne && nowMs - this.lastOverspeedMs >= 3500) {
        this.lastOverspeedMs = nowMs;
        push('OVERSPEED', 'Airspeed, Airspeed', 98);
      }
    }

    // 3. TAWS-B Terrain Alerts (honors inhibitTaws)
    if (!this.settings.inhibitTaws && airborne) {
      const casTerrainWarn = state.alerts.some(
        (a) => !a.acknowledged && a.severity === 'WARNING' && /TERRAIN|PULL UP|OBSTACLE/i.test(a.message)
      );
      const casTerrainCaut = state.alerts.some(
        (a) => !a.acknowledged && a.severity === 'CAUTION' && /TERRAIN|OBSTACLE/i.test(a.message)
      );
      const agl = t.radarAltFt;
      const inLandingConfig = flapsPct >= 50 && t.verticalSpeedFpm > -950;
      const sinkRateWarn = !inLandingConfig && agl > 30 && agl < 320 && t.verticalSpeedFpm < -950;
      const sinkRateCaut = !inLandingConfig && agl > 50 && agl < 550 && t.verticalSpeedFpm < -750;

      if ((casTerrainWarn || sinkRateWarn) && nowMs - this.lastTawsWarnMs >= 4500) {
        this.lastTawsWarnMs = nowMs;
        push('TAWS_WARNING', 'Terrain, Pull Up', 96);
      } else if ((casTerrainCaut || sinkRateCaut) && nowMs - this.lastTawsCautMs >= 8000) {
        this.lastTawsCautMs = nowMs;
        push('TAWS_CAUTION', 'Caution, Terrain', 82);
      }
    }

    // 4. Traffic Advisory (honors inhibitTraffic)
    if (!this.settings.inhibitTraffic && airborne) {
      const hasTa = world.traffic.some((tr) => tr.threat === 'TA');
      if (hasTa && nowMs - this.lastTrafficMs >= 12000) {
        this.lastTrafficMs = nowMs;
        push('TRAFFIC', 'Traffic, Traffic', 85);
      }
    }

    // 5. BARO Minimums Callout ("Minimums, Minimums")
    if (bugs.minimumsFt === null) {
      this.lastMinFt = null;
      this.minArmed = false;
      this.minFired = false;
    } else {
      if (this.lastMinFt !== bugs.minimumsFt) {
        this.lastMinFt = bugs.minimumsFt;
        this.minFired = false;
        this.minArmed = airborne && t.indicatedAltFt >= bugs.minimumsFt + 150;
      }
      if (airborne) {
        if (!this.minArmed && t.indicatedAltFt >= bugs.minimumsFt + 150) {
          this.minArmed = true;
          this.minFired = false;
        }
        if (this.minFired && t.indicatedAltFt > bugs.minimumsFt + 50) {
          this.minFired = false;
        }
        if (
          this.minArmed &&
          !this.minFired &&
          t.indicatedAltFt <= bugs.minimumsFt &&
          !this.settings.inhibitMinimums
        ) {
          this.minFired = true;
          push('MINIMUMS', 'Minimums, Minimums', 88);
        }
      } else {
        this.minArmed = false;
      }
    }

    // 6. 500-Foot AGL Callout ("Five Hundred")
    if (airborne) {
      if (t.radarAltFt >= 700) {
        this.fiveHundredArmed = true;
        this.fiveHundredFired = false;
      }
      if (
        this.fiveHundredArmed &&
        !this.fiveHundredFired &&
        t.radarAltFt <= 500 &&
        t.radarAltFt > 50 &&
        t.verticalSpeedFpm < -50 &&
        !this.settings.inhibitMinimums
      ) {
        this.fiveHundredFired = true;
        push('FIVE_HUNDRED', 'Five Hundred', 75);
      }
    } else {
      this.fiveHundredArmed = false;
      this.fiveHundredFired = false;
    }

    // 7. Altitude Alerter Chime (1000 ft to go / 200 ft deviation; inhibited on GS/GP or ground)
    const gsGpActive = afcs.verticalActive === 'GS' || afcs.verticalActive === 'GP';
    if (this.lastSelAltFt === null || Math.abs(bugs.selectedAltitudeFt - this.lastSelAltFt) >= 50) {
      this.lastSelAltFt = bugs.selectedAltitudeFt;
      const d = Math.abs(t.indicatedAltFt - bugs.selectedAltitudeFt);
      this.altArmedApproach = d > 1000;
      this.altApproachFired = false;
      this.altCaptured = d <= 200;
    }

    if (airborne && !gsGpActive && !this.settings.inhibitAltAlert) {
      const delta = Math.abs(t.indicatedAltFt - bugs.selectedAltitudeFt);
      if (delta > 1050) {
        this.altArmedApproach = true;
        this.altApproachFired = false;
      }
      if (this.altArmedApproach && !this.altApproachFired && delta <= 1000 && delta > 200) {
        this.altApproachFired = true;
        push('ALT_APPROACH', null, 60);
      }
      if (delta <= 180) {
        this.altCaptured = true;
      } else if (this.altCaptured && delta > 200 && nowMs - this.lastAltDevMs >= 15000) {
        this.lastAltDevMs = nowMs;
        push('ALT_DEVIATION', null, 70);
      }
    }

    return fired;
  }
}
