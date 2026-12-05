/**
 * Garmin AXIS <-> Working Title G1000 NXi Single-Source-of-Truth Bridge Plugin
 * Supports MSFS 2020 (AS1000_PFD / AS1000_MFD) and MSFS 2024 (AS1000v2_PFD / AS1000v2_MFD).
 *
 * Strictly read/call-only on public WT G1000 NXi binder.fms & binder.bus APIs:
 *   - ZERO monkey-patching of Fms, LNavComputer, APNavDirector, or DOM
 *   - 100% compatible with slavadon/msfs-g1000nxi-enhancements (and automatically benefits
 *     from its missed-approach load fix and ILS nav-to-nav fix when installed!)
 *   - Zero WebGL, ES2019 Coherent GT safe, singleton reconnecting WebSocket
 */
(function () {
  const sdk = window.msfssdk;
  if (!sdk || typeof sdk.registerPlugin !== 'function') {
    return;
  }

  const g1000Mod = window.g1000nximfd || window.g1000nxipfd || {};
  const BasePlugin = g1000Mod.G1000AvionicsPlugin || sdk.AvionicsPlugin;
  if (!BasePlugin) {
    return;
  }

  if (window.__GARMIN_AXIS_WTG1000_BRIDGE_INSTALLED__) {
    return;
  }
  window.__GARMIN_AXIS_WTG1000_BRIDGE_INSTALLED__ = true;

  const isMfd = Boolean(window.g1000nximfd);
  const unitName = isMfd ? 'mfd' : 'pfd';
  const WS_URL = 'ws://127.0.0.1:18116/ws?role=wtg1000&unit=' + unitName;
  const METERS_TO_NM = 1 / 1852;
  const METERS_TO_FT = 3.280839895;

  function detectRuntime() {
    try {
      const url = typeof window.location === 'object' ? String(window.location.href || '') : '';
      if (url.indexOf('WTG1000v2') >= 0 || url.indexOf('AS1000v2') >= 0) {
        return 'wtg1000v2';
      }
    } catch (e) {}
    return 'wtg1000';
  }

  function safeSimVar(name, unit, fallback) {
    try {
      if (typeof SimVar !== 'undefined' && typeof SimVar.GetSimVarValue === 'function') {
        const v = SimVar.GetSimVarValue(name, unit);
        if (v !== undefined && v !== null && !isNaN(Number(v))) {
          return Number(v);
        }
      }
    } catch (e) {}
    return fallback;
  }

  function safeIdentFromIcao(icao) {
    if (!icao || typeof icao !== 'string') return '';
    try {
      if (sdk.ICAO && typeof sdk.ICAO.getIdent === 'function') {
        return String(sdk.ICAO.getIdent(icao) || '').trim();
      }
    } catch (e) {}
    return icao.slice(7).trim() || icao.trim();
  }

  function mapWaypointKind(icao, legType) {
    try {
      if (sdk.ICAO && typeof sdk.ICAO.getFacilityType === 'function' && icao) {
        const ft = sdk.ICAO.getFacilityType(icao);
        if (ft === sdk.FacilityType.Airport) return 'AIRPORT';
        if (ft === sdk.FacilityType.VOR || ft === sdk.FacilityType.NDB) return 'NAVAID';
        if (ft === sdk.FacilityType.RWY) return 'RWY';
        if (ft === sdk.FacilityType.USR) return 'USER';
        return 'FIX';
      }
    } catch (e) {}
    if (icao && icao[0] === 'A') return 'AIRPORT';
    if (icao && (icao[0] === 'V' || icao[0] === 'N')) return 'NAVAID';
    if (icao && icao[0] === 'R') return 'RWY';
    return legType ? 'FIX' : 'USER';
  }

  function mapLegRole(legDef) {
    try {
      const flags = (legDef && legDef.leg && legDef.leg.fixTypeFlags) || 0;
      const defFlags = (legDef && legDef.flags) || 0;
      const FTF = sdk.FixTypeFlags || {};
      const LDF = sdk.LegDefinitionFlags || {};
      if (LDF.MissedApproach && (defFlags & LDF.MissedApproach) === LDF.MissedApproach) {
        if (FTF.MAHP && (flags & FTF.MAHP) === FTF.MAHP) return 'MAHP';
        return 'MAHP';
      }
      if (FTF.FAF && (flags & FTF.FAF) === FTF.FAF) return 'FAF';
      if (FTF.MAP && (flags & FTF.MAP) === FTF.MAP) return 'MAP';
      if (FTF.IAF && (flags & FTF.IAF) === FTF.IAF) return 'IAF';
      if (FTF.IF && (flags & FTF.IF) === FTF.IF) return 'IF';
      if (FTF.MAHP && (flags & FTF.MAHP) === FTF.MAHP) return 'MAHP';
    } catch (e) {}
    return 'ENROUTE';
  }

  function mapLateralMode(code) {
    const M = sdk.APLateralModes || {};
    if (code === M.ROLL) return 'ROL';
    if (code === M.LEVEL) return 'LVL';
    if (code === M.HEADING) return 'HDG';
    if (code === M.TRACK) return 'TRK';
    if (code === M.GPSS) return 'GPS';
    if (code === M.VOR) return 'VOR';
    if (code === M.LOC) return 'LOC';
    if (code === M.BC) return 'BC';
    if (code === M.TO) return 'TO';
    if (code === M.GA) return 'GA';
    // Numeric fallback matching MSFS SDK APLateralModes enum
    switch (Number(code)) {
      case 1: return 'ROL';
      case 2: return 'LVL';
      case 3: return 'HDG';
      case 4: return 'GPS';
      case 5: return 'VOR';
      case 6: return 'LOC';
      case 7: return 'BC';
      case 8: return 'TO';
      case 9: return 'GA';
      case 10: return 'TRK';
      default: return '';
    }
  }

  function mapVerticalMode(code) {
    const M = sdk.APVerticalModes || {};
    if (code === M.LEVEL) return 'LVL';
    if (code === M.ALT) return 'ALT';
    if (code === M.PITCH) return 'PIT';
    if (code === M.VS) return 'VS';
    if (code === M.FLC) return 'IAS';
    if (code === M.CAP) return 'ALTS';
    if (code === M.PATH) return 'VPTH';
    if (code === M.GP) return 'GP';
    if (code === M.GS) return 'GS';
    if (code === M.TO) return 'TO';
    if (code === M.GA) return 'GA';
    switch (Number(code)) {
      case 1: return 'LVL';
      case 2: return 'ALT';
      case 3: return 'PIT';
      case 4: return 'VS';
      case 5: return 'IAS';
      case 6: return 'ALTS';
      case 7: return 'VPTH';
      case 8: return 'GP';
      case 9: return 'GS';
      case 10: return 'TO';
      case 11: return 'GA';
      default: return '';
    }
  }

  function mapAltCapArmed(code) {
    const A = sdk.APAltitudeModes || {};
    if (code === A.ALTS) return 'ALTS';
    if (code === A.ALTV) return 'ALTV';
    switch (Number(code)) {
      case 1: return 'ALTS';
      case 2: return 'ALTV';
      default: return null;
    }
  }

  function mapCdiScaleLabel(raw) {
    if (typeof raw === 'string') {
      const u = raw.toUpperCase();
      if (u.indexOf('LPV') >= 0 || u.indexOf('L/VNAV') >= 0) return { phase: 'LPV', rnp: 0.3 };
      if (u.indexOf('LNAV') >= 0 || u.indexOf('MAPR') >= 0) return { phase: 'LNAV', rnp: 0.3 };
      if (u.indexOf('TERM') >= 0 || u.indexOf('DPRT') >= 0) return { phase: 'TERM', rnp: 1.0 };
      return { phase: 'ENR', rnp: 2.0 };
    }
    const n = Number(raw);
    // WT CDIScaleLabel numeric enum: 0=Departure, 1=Terminal, 2=Enroute, 3=Oceanic, 4+=Approach/LNAV/LPV
    if (n === 0 || n === 1) return { phase: 'TERM', rnp: 1.0 };
    if (n >= 4 && n <= 12) return { phase: n >= 7 ? 'LPV' : 'LNAV', rnp: 0.3 };
    return { phase: 'ENR', rnp: 2.0 };
  }

  function formatApproachName(appr) {
    try {
      const garmin = window.garminsdk;
      if (garmin && garmin.FmsUtils && typeof garmin.FmsUtils.getApproachNameAsString === 'function') {
        return garmin.FmsUtils.getApproachNameAsString(appr);
      }
    } catch (e) {}
    return String((appr && appr.name) || 'APPROACH');
  }

  function formatRunwayDesig(rwy) {
    if (!rwy) return '';
    const num = String(rwy.direction || '').padStart(2, '0');
    const des = rwy.runwayDesignator === 1 ? 'L' : rwy.runwayDesignator === 2 ? 'R' : rwy.runwayDesignator === 3 ? 'C' : '';
    return num + des;
  }

  class GarminAxisWtBridgePlugin extends BasePlugin {
    onInstalled() {
      try {
        const binder = this.binder;
        if (!binder || !binder.bus) {
          return;
        }
        this._fms = binder.fms || null;
        this._bus = binder.bus;
        this._ws = null;
        this._reconnectTimer = null;
        this._lastFplPushMs = 0;
        this._fplTimer = null;
        this._cachedProcLabel = null;
        this._cachedAptFacs = {};

        // Live bus state accumulators
        this._lnav = {
          dtkDeg: null,
          brgDeg: null,
          disNm: null,
          xtkNm: 0,
          rnpNm: 2.0,
          cdiPhase: 'ENR',
          isSuspended: false,
          isTracking: false,
        };
        this._vnav = {
          todDistNm: null,
          vsrFpm: null,
          vertDevFt: null,
          nextConstraintAltFt: null,
          fpaDeg: -3.0,
          vnavState: 0,
          gpApproachMode: 0,
          gpVertDevFt: null,
          gpDistFt: 0,
          gpVsrFpm: null,
          gpFpaDeg: null,
        };
        this._cdiSource = 'GPS';

        this._subscribeBus();
        this._connectWs();
      } catch (e) {
        console.error('GarminAxisWtBridgePlugin: onInstalled error', e);
      }
    }

    _connectWs() {
      if (this._reconnectTimer) {
        clearTimeout(this._reconnectTimer);
        this._reconnectTimer = null;
      }
      if (this._ws && (this._ws.readyState === 0 || this._ws.readyState === 1)) {
        return;
      }

      try {
        const ws = new WebSocket(WS_URL);
        this._ws = ws;

        ws.onopen = () => {
          const enhVer =
            typeof window.__WTG1000_NXI_ENHANCEMENTS_VER__ === 'number'
              ? window.__WTG1000_NXI_ENHANCEMENTS_VER__
              : null;
          this._send({
            type: 'WT_HELLO',
            unit: unitName,
            runtime: detectRuntime(),
            enhancementsVer: enhVer,
          });
          // Push initial Flight Plan snapshot immediately on connect
          this._pushFlightPlanNow();
        };

        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data || '{}'));
            if (msg.type === 'WT_EXEC_COMMAND' && msg.command) {
              void this._executeCommand(msg.command);
            } else if (msg.type === 'WT_QUERY_PROCEDURES' && msg.requestId && msg.airportIdent) {
              void this._handleQueryProcedures(msg.requestId, msg.airportIdent);
            }
          } catch (e) {}
        };

        ws.onclose = () => {
          if (this._ws === ws) this._ws = null;
          this._scheduleReconnect();
        };

        ws.onerror = () => {
          try { ws.close(); } catch (e) {}
        };
      } catch (e) {
        this._scheduleReconnect();
      }
    }

    _scheduleReconnect() {
      if (this._reconnectTimer) return;
      this._reconnectTimer = setTimeout(() => {
        this._reconnectTimer = null;
        this._connectWs();
      }, 3000);
    }

    _send(obj) {
      try {
        if (this._ws && this._ws.readyState === 1) {
          this._ws.send(JSON.stringify(obj));
        }
      } catch (e) {}
    }

    _subscribeBus() {
      const sub = this._bus.getSubscriber();
      const scheduleFpl = () => this._scheduleFplPush(80);

      // Flight plan mutation & calculation events
      ['fplLegChange', 'fplActiveLegChange', 'fplSegmentChange', 'fplCalculated', 'fplCopied', 'fplDirectToDataChanged', 'fplProcDetailsChanged', 'fplOriginDestChanged'].forEach((topic) => {
        try {
          sub.on(topic).handle(scheduleFpl);
        } catch (e) {}
      });

      // Live LNAV guidance topics
      try {
        sub.on('lnavdata_dtk_mag').handle((v) => {
          if (typeof v === 'number' && !isNaN(v)) this._lnav.dtkDeg = ((Math.round(v) % 360) + 360) % 360 || 360;
        });
      } catch (e) {}
      try {
        sub.on('lnavdata_waypoint_bearing_mag').handle((v) => {
          if (typeof v === 'number' && !isNaN(v)) this._lnav.brgDeg = ((Math.round(v) % 360) + 360) % 360 || 360;
        });
      } catch (e) {}
      try {
        sub.on('lnavdata_waypoint_distance').handle((v) => {
          if (typeof v === 'number' && !isNaN(v)) this._lnav.disNm = Math.max(0, v);
        });
      } catch (e) {}
      try {
        sub.on('lnavdata_xtk').handle((v) => {
          // WT LNAV xtk is positive when aircraft is RIGHT of course (matches Axis FlightPlanEngine & Gfc500Engine!)
          if (typeof v === 'number' && !isNaN(v)) this._lnav.xtkNm = v;
        });
      } catch (e) {}
      try {
        sub.on('lnavdata_cdi_scale').handle((v) => {
          if (typeof v === 'number' && v > 0) this._lnav.rnpNm = v;
        });
      } catch (e) {}
      try {
        sub.on('lnavdata_cdi_scale_label').handle((v) => {
          const mapped = mapCdiScaleLabel(v);
          this._lnav.cdiPhase = mapped.phase;
          if (this._lnav.rnpNm <= 0) this._lnav.rnpNm = mapped.rnp;
        });
      } catch (e) {}
      try {
        sub.on('lnav_is_suspended').handle((v) => {
          this._lnav.isSuspended = Boolean(v);
          scheduleFpl();
        });
      } catch (e) {}
      try {
        sub.on('lnav_is_tracking').handle((v) => {
          this._lnav.isTracking = Boolean(v);
        });
      } catch (e) {}

      // Live VNAV guidance topics
      try {
        sub.on('vnav_tod_distance').handle((v) => {
          if (typeof v === 'number' && isFinite(v) && v >= 0) this._vnav.todDistNm = Number((v * METERS_TO_NM).toFixed(1));
          else this._vnav.todDistNm = null;
        });
      } catch (e) {}
      try {
        sub.on('vnav_required_vs').handle((v) => {
          if (typeof v === 'number' && isFinite(v)) this._vnav.vsrFpm = Math.round(v);
          else this._vnav.vsrFpm = null;
        });
      } catch (e) {}
      try {
        sub.on('vnav_vertical_deviation').handle((v) => {
          if (typeof v === 'number' && isFinite(v) && Math.abs(v) < 50000) this._vnav.vertDevFt = Math.round(v);
          else this._vnav.vertDevFt = null;
        });
      } catch (e) {}
      try {
        sub.on('vnav_next_constraint_altitude').handle((v) => {
          if (typeof v === 'number' && isFinite(v) && v > 0 && v < 45000) this._vnav.nextConstraintAltFt = Math.round(v * METERS_TO_FT);
          else this._vnav.nextConstraintAltFt = null;
        });
      } catch (e) {}
      try {
        sub.on('vnav_constraint_altitude').handle((v) => {
          if (typeof v === 'number' && isFinite(v) && v > 0 && v < 45000) this._vnav.nextConstraintAltFt = Math.round(v);
        });
      } catch (e) {}
      try {
        sub.on('vnav_fpa').handle((v) => {
          if (typeof v === 'number' && isFinite(v) && v !== 0) this._vnav.fpaDeg = Number((-Math.abs(v)).toFixed(1));
        });
      } catch (e) {}
      try {
        sub.on('vnav_state').handle((v) => {
          this._vnav.vnavState = Number(v || 0);
        });
      } catch (e) {}
      // Live RNAV LPV / LNAV+V Final Approach Glidepath (GP) topics
      try {
        sub.on('gp_approach_mode').handle((v) => {
          this._vnav.gpApproachMode = Number(v || 0);
        });
      } catch (e) {}
      try {
        sub.on('gp_vertical_deviation').handle((v) => {
          if (typeof v === 'number' && isFinite(v) && Math.abs(v) < 50000) this._vnav.gpVertDevFt = Math.round(v);
          else this._vnav.gpVertDevFt = null;
        });
      } catch (e) {}
      try {
        sub.on('gp_distance').handle((v) => {
          this._vnav.gpDistFt = typeof v === 'number' && isFinite(v) && v > 0 ? v : 0;
        });
      } catch (e) {}
      try {
        sub.on('gp_required_vs').handle((v) => {
          if (typeof v === 'number' && isFinite(v) && Math.abs(v) < 10000) this._vnav.gpVsrFpm = Math.round(v);
          else this._vnav.gpVsrFpm = null;
        });
      } catch (e) {}
      try {
        sub.on('gp_fpa').handle((v) => {
          if (typeof v === 'number' && isFinite(v) && v !== 0) this._vnav.gpFpaDeg = Number((-Math.abs(v)).toFixed(1));
          else this._vnav.gpFpaDeg = null;
        });
      } catch (e) {}

      // Live CDI Source
      try {
        sub.on('cdi_select').handle((src) => {
          if (!src) return;
          if (src.type === sdk.NavSourceType.Gps) {
            this._cdiSource = 'GPS';
          } else if (Number(src.index) === 2) {
            this._cdiSource = 'VOR2';
          } else {
            const hasLoc = safeSimVar('NAV HAS LOCALIZER:1', 'Bool', 0) > 0.5;
            this._cdiSource = hasLoc ? 'LOC1' : 'VOR1';
          }
          this._send({
            type: 'WT_FMA_SNAPSHOT',
            fma: {
              lateralActive: this._lastFma ? this._lastFma.lateralActive : 'ROL',
              lateralArmed: this._lastFma ? this._lastFma.lateralArmed : null,
              verticalActive: this._lastFma ? this._lastFma.verticalActive : 'PIT',
              verticalArmed: this._lastFma ? this._lastFma.verticalArmed : null,
              verticalApproachArmed: this._lastFma ? this._lastFma.verticalApproachArmed : null,
              vnavArmed: this._lastFma ? this._lastFma.vnavArmed : false,
              apprArmed: this._lastFma ? this._lastFma.apprArmed : false,
              cdiSource: this._cdiSource,
            },
          });
        });
      } catch (e) {}

      // Live WT G1000 NXi FMA (active + armed lateral/vertical/approach/VNAV!)
      try {
        sub.on('fma_data').handle((fma) => {
          if (!fma) return;
          const latAct = mapLateralMode(fma.lateralActive) || 'ROL';
          const latArm = mapLateralMode(fma.lateralArmed) || null;
          const vertAct = mapVerticalMode(fma.verticalActive) || 'PIT';
          const vertArm = mapVerticalMode(fma.verticalArmed) || mapAltCapArmed(fma.verticalAltitudeArmed) || null;
          const vapprArm = mapVerticalMode(fma.verticalApproachArmed) || null;
          const vnavArmed = vertArm === 'VPTH' || vertAct === 'VPTH' || this._vnav.vnavState >= 2;
          const apprArmed = vapprArm === 'GP' || vapprArm === 'GS' || vertAct === 'GP' || vertAct === 'GS';

          const payload = {
            lateralActive: latAct,
            lateralArmed: latArm,
            verticalActive: vertAct,
            verticalArmed: vertArm,
            verticalApproachArmed: vapprArm,
            vnavArmed: vnavArmed,
            apprArmed: apprArmed,
            cdiSource: this._cdiSource,
          };
          this._lastFma = payload;
          this._send({ type: 'WT_FMA_SNAPSHOT', fma: payload });
        });
      } catch (e) {}

      // Periodic 2 Hz guidance push while connected so live DIS/ETE/XTK/VDEV stay smooth on AXIS
      setInterval(() => {
        if (this._ws && this._ws.readyState === 1) {
          this._pushFlightPlanNow();
        }
      }, 500);
    }

    _scheduleFplPush(delayMs) {
      if (this._fplTimer) return;
      this._fplTimer = setTimeout(() => {
        this._fplTimer = null;
        this._pushFlightPlanNow();
      }, delayMs || 80);
    }

    _pushFlightPlanNow() {
      const fms = this._fms;
      if (!fms || !this._ws || this._ws.readyState !== 1) return;

      try {
        const snapshot = this._serializeFlightPlan(fms);
        this._send({ type: 'WT_FPL_SNAPSHOT', flightPlan: snapshot });
      } catch (e) {
        // Ignore transient mid-calculation plan read errors
      }
    }

    _serializeFlightPlan(fms) {
      const garmin = window.garminsdk;
      const dtoState = typeof fms.getDirectToState === 'function' ? fms.getDirectToState() : 0;
      const isDtoRandom = Boolean(garmin && garmin.DirectToState && dtoState === garmin.DirectToState.TORANDOM);
      const isDtoExisting = Boolean(garmin && garmin.DirectToState && dtoState === garmin.DirectToState.TOEXISTING);

      const waypoints = [];
      let activeLegIndex = -1;
      let holdSpec = null;
      let procName = null;

      let plan = null;
      if (isDtoRandom && typeof fms.hasDirectToFlightPlan === 'function' && fms.hasDirectToFlightPlan()) {
        plan = fms.getDirectToFlightPlan();
      } else if (typeof fms.hasPrimaryFlightPlan === 'function' && fms.hasPrimaryFlightPlan()) {
        plan = fms.getPrimaryFlightPlan();
      }

      const gsKt = Math.max(40, safeSimVar('GROUND VELOCITY', 'knots', 0));
      const nowMs = Date.now();
      let cumNm = 0;

      if (plan) {
        const activeGlobal = plan.activeLateralLeg;
        const Lt = sdk.LegType || {};

        for (let sIdx = 0; sIdx < plan.segmentCount; sIdx++) {
          const seg = plan.getSegment(sIdx);
          if (!seg || !Array.isArray(seg.legs)) continue;

          for (let lIdx = 0; lIdx < seg.legs.length; lIdx++) {
            const legDef = seg.legs[lIdx];
            if (!legDef || !legDef.leg) continue;

            const lType = legDef.leg.type;
            if (lType === Lt.Discontinuity || lType === Lt.ThruDiscontinuity) continue;

            const globalIdx = seg.offset + lIdx;
            const calc = legDef.calculated;
            const endLat = (calc && typeof calc.endLat === 'number' && !isNaN(calc.endLat))
              ? calc.endLat
              : (typeof legDef.leg.lat === 'number' ? legDef.leg.lat : null);
            const endLon = (calc && typeof calc.endLon === 'number' && !isNaN(calc.endLon))
              ? calc.endLon
              : (typeof legDef.leg.lon === 'number' ? legDef.leg.lon : null);

            if (endLat === null || endLon === null || (endLat === 0 && endLon === 0)) continue;

            const icao = legDef.leg.fixIcao || '';
            const ident = String(legDef.name || safeIdentFromIcao(icao) || 'WPT').trim();
            const isHold = lType === Lt.HM || lType === Lt.HF || lType === Lt.HA;

            const legDistNm = calc && typeof calc.distance === 'number' && calc.distance > 0
              ? Number((calc.distance * METERS_TO_NM).toFixed(1))
              : null;
            if (legDistNm !== null) cumNm += legDistNm;

            const dtkDeg = calc && typeof calc.initialDtk === 'number' && !isNaN(calc.initialDtk)
              ? (((Math.round(calc.initialDtk) % 360) + 360) % 360 || 360)
              : null;

            let altConstraintFt = null;
            if (legDef.verticalData && legDef.verticalData.altDesc && legDef.verticalData.altitude1 > 0) {
              altConstraintFt = Math.round(legDef.verticalData.altitude1 * METERS_TO_FT);
            }

            const eteSec = legDistNm !== null && gsKt > 15 ? Math.round((legDistNm / gsKt) * 3600) : null;
            const uid = 'wt_' + seg.segmentIndex + '_' + lIdx + '_' + ident;
            const wpIdx = waypoints.length;

            if (globalIdx === activeGlobal) {
              activeLegIndex = wpIdx;
            }

            waypoints.push({
              uid: uid,
              ident: ident,
              name: seg.segmentType === sdk.FlightPlanSegmentType.Approach ? 'Approach' :
                    seg.segmentType === sdk.FlightPlanSegmentType.Arrival ? 'Arrival' :
                    seg.segmentType === sdk.FlightPlanSegmentType.Departure ? 'Departure' :
                    isHold ? 'Hold' : ident,
              kind: mapWaypointKind(icao, lType),
              lat: endLat,
              lon: endLon,
              elevFt: 0,
              altitudeConstraintFt: altConstraintFt,
              legRole: mapLegRole(legDef),
              dtkDeg: dtkDeg,
              legDistNm: legDistNm,
              cumDistNm: Number(cumNm.toFixed(1)),
              eteSec: eteSec,
              etaMs: eteSec !== null ? nowMs + eteSec * 1000 : null,
              wtSegIndex: seg.segmentIndex,
              wtLegIndex: lIdx,
              wtIcao: icao,
            });

            // Pick the FIRST upcoming/active hold (never let a later missed-approach hold overwrite an active HILPT!)
            if (isHold && globalIdx >= activeGlobal && !holdSpec) {
              const holdFixIdent = safeIdentFromIcao(icao) || ident;
              holdSpec = {
                waypointUid: uid,
                ident: holdFixIdent,
                lat: endLat,
                lon: endLon,
                inboundCourseDeg: Math.round(legDef.leg.course || dtkDeg || 360),
                turnDirection: legDef.leg.turnDirection === 1 ? 'L' : 'R',
                legDistNm: legDef.leg.distanceMinutes ? 4.0 : Math.max(2, Number(((legDef.leg.distance || 7408) * METERS_TO_NM).toFixed(1))),
                entryType: 'DIRECT',
                active: globalIdx === activeGlobal,
              };
            }
          }
        }

        // Determine active procedure label
        if (plan.procedureDetails) {
          const pd = plan.procedureDetails;
          if (pd.approachIndex >= 0 || pd.approachFacilityIcao) {
            procName = this._cachedProcLabel || (safeIdentFromIcao(pd.approachFacilityIcao || plan.destinationAirport) + ' APPROACH');
          } else if (pd.arrivalIndex >= 0) {
            procName = this._cachedProcLabel || (safeIdentFromIcao(plan.destinationAirport) + ' ARRIVAL');
          } else if (pd.departureIndex >= 0) {
            procName = this._cachedProcLabel || (safeIdentFromIcao(plan.originAirport) + ' DEPARTURE');
          }
        }
      }

      const activeWp = activeLegIndex >= 0 && activeLegIndex < waypoints.length ? waypoints[activeLegIndex] : null;
      const prevWp = activeLegIndex > 0 ? waypoints[activeLegIndex - 1] : null;
      const obsActive = safeSimVar('GPS OBS ACTIVE', 'Bool', 0) > 0.5;
      const obsCourseDeg = Math.round(safeSimVar('GPS OBS VALUE', 'Degrees', 360)) || 360;
      const suspended = this._lnav.isSuspended || safeSimVar('L:WTAP_LNav_Is_Suspended', 'Number', 0) > 0.5;

      const disNm = this._lnav.disNm !== null ? Number(this._lnav.disNm.toFixed(1)) : (activeWp ? activeWp.legDistNm : null);
      const rnpNm = Math.max(0.1, this._lnav.rnpNm || 2.0);
      // Positive xtkNm = aircraft RIGHT of course -> CDI needle deflects LEFT (-1)
      const cdiDeflection = Math.max(-1, Math.min(1, -(this._lnav.xtkNm || 0) / rnpNm));
      const eteSec = disNm !== null && gsKt > 15 ? Math.round((disNm / gsKt) * 3600) : null;
      const useGp =
        this._vnav.gpApproachMode > 0 &&
        this._vnav.gpVertDevFt !== null &&
        this._vnav.gpDistFt > 0 &&
        this._vnav.gpDistFt < 182283;
      const effectiveVertDevFt = useGp ? this._vnav.gpVertDevFt : this._vnav.vertDevFt;
      const effectiveVsrFpm = useGp && this._vnav.gpVsrFpm !== null ? this._vnav.gpVsrFpm : this._vnav.vsrFpm;
      const effectiveFpaDeg = useGp && this._vnav.gpFpaDeg !== null ? this._vnav.gpFpaDeg : (this._vnav.fpaDeg || -3.0);
      let vdiDefl = null;
      if (useGp) {
        // Matches Garmin G1000 NXi LPV angular scale: tan(2.0 deg) * distanceFt, clamped to [200, 1000] ft.
        // WT gp_vertical_deviation is positive when glidepath is ABOVE aircraft -> positive vdiDeflection moves PFW diamond UP!
        const gpScaleFt = Math.max(200, Math.min(1000, Math.tan((2.0 * Math.PI) / 180) * this._vnav.gpDistFt));
        vdiDefl = Math.max(-1, Math.min(1, effectiveVertDevFt / gpScaleFt));
      } else if (effectiveVertDevFt !== null) {
        // Matches Garmin G1000 NXi enroute VNAV full-scale +/-750 ft (positive = VNAV path ABOVE aircraft -> diamond UP)
        vdiDefl = Math.max(-1, Math.min(1, effectiveVertDevFt / 750));
      }

      return {
        waypoints: waypoints,
        activeLegIndex: activeLegIndex,
        isDirectTo: isDtoRandom || isDtoExisting,
        directToOrigin: null,
        obsActive: obsActive,
        obsCourseDeg: obsCourseDeg,
        suspended: suspended,
        activeProcedureName: procName,
        hold: holdSpec,
        nav: {
          activeIdent: activeWp ? activeWp.ident : null,
          fromIdent: isDtoRandom ? null : (prevWp ? prevWp.ident : null),
          dtkDeg: this._lnav.dtkDeg !== null ? this._lnav.dtkDeg : (activeWp ? activeWp.dtkDeg : null),
          brgDeg: this._lnav.brgDeg !== null ? this._lnav.brgDeg : (activeWp ? activeWp.dtkDeg : null),
          disNm: disNm,
          xtkNm: Number((this._lnav.xtkNm || 0).toFixed(2)),
          cdiDeflection: cdiDeflection,
          rnpNm: rnpNm,
          cdiPhase: this._lnav.cdiPhase || 'ENR',
          toFrom: activeWp ? 'TO' : 'NONE',
          eteSec: eteSec,
          etaMs: eteSec !== null ? nowMs + eteSec * 1000 : null,
          nextConstraintIdent: activeWp && activeWp.altitudeConstraintFt ? activeWp.ident : null,
          nextConstraintAltFt: this._vnav.nextConstraintAltFt !== null ? this._vnav.nextConstraintAltFt : (activeWp ? activeWp.altitudeConstraintFt : null),
          todDistNm: this._vnav.todDistNm,
          vsrFpm: effectiveVsrFpm,
          vertDevFt: effectiveVertDevFt,
          vdiDeflection: vdiDefl,
          fpaDeg: effectiveFpaDeg,
        },
      };
    }

    async _findFacility(fms, ident, hintLat, hintLon, airportsOnly) {
      if (!fms || !fms.facLoader || !ident) return null;
      const clean = String(ident).trim().toUpperCase();
      if (!clean) return null;

      const searchOnce = async (typeEnum) => {
        const icaos = await fms.facLoader.searchByIdent(typeEnum, clean, 16);
        if (!Array.isArray(icaos) || icaos.length === 0) return null;

        let bestFac = null;
        let bestDist = Infinity;
        const refLat = typeof hintLat === 'number' ? hintLat : safeSimVar('PLANE LATITUDE', 'degrees', 0);
        const refLon = typeof hintLon === 'number' ? hintLon : safeSimVar('PLANE LONGITUDE', 'degrees', 0);

        for (let i = 0; i < icaos.length; i++) {
          const ic = icaos[i];
          if (safeIdentFromIcao(ic).trim().toUpperCase() !== clean) continue;
          try {
            const facType = sdk.ICAO.getFacilityType(ic);
            const fac = await fms.facLoader.getFacility(facType, ic);
            if (!fac) continue;
            const d = Math.hypot((fac.lat || 0) - refLat, (fac.lon || 0) - refLon);
            if (d < bestDist) {
              bestDist = d;
              bestFac = fac;
            }
          } catch (e) {}
        }
        return bestFac;
      };

      try {
        const allType = sdk.FacilitySearchType ? sdk.FacilitySearchType.All : 0;
        const aptType = sdk.FacilitySearchType ? sdk.FacilitySearchType.Airport : 2;
        if (airportsOnly) {
          const aptFac = await searchOnce(aptType);
          if (aptFac) return aptFac;
        }
        return await searchOnce(allType);
      } catch (e) {
        return null;
      }
    }

    async _handleQueryProcedures(requestId, airportIdent) {
      const clean = String(airportIdent || '').trim().toUpperCase();
      const empty = {
        airportIdent: clean,
        source: 'fallback',
        departures: [],
        arrivals: [],
        approaches: [],
        visualRunways: [],
      };
      const fms = this._fms;
      if (!fms || !fms.facLoader || !clean) {
        this._send({ type: 'WT_PROCEDURES_RESULT', requestId: requestId, catalog: empty });
        return;
      }

      try {
        const fac = await this._findFacility(fms, clean, undefined, undefined, true);
        if (!fac) {
          this._send({ type: 'WT_PROCEDURES_RESULT', requestId: requestId, catalog: empty });
          return;
        }
        this._cachedAptFacs[clean] = fac;

        const departures = (fac.departures || []).map((dep, idx) => ({
          index: idx,
          name: String(dep.name || ('DEP ' + (idx + 1))),
          transitions: (dep.enRouteTransitions || []).map((tr, tIdx) => ({
            index: tIdx,
            name: String(tr.name || ('TRANS ' + (tIdx + 1))),
          })),
          runwayTransitions: (dep.runwayTransitions || []).map((rt, rIdx) => ({
            index: rIdx,
            name: 'RWY ' + String(rt.runwayNumber || '') + (rt.runwayDesignation === 1 ? 'L' : rt.runwayDesignation === 2 ? 'R' : rt.runwayDesignation === 3 ? 'C' : ''),
          })),
        }));

        const arrivals = (fac.arrivals || []).map((arr, idx) => ({
          index: idx,
          name: String(arr.name || ('ARR ' + (idx + 1))),
          transitions: (arr.enRouteTransitions || []).map((tr, tIdx) => ({
            index: tIdx,
            name: String(tr.name || ('TRANS ' + (tIdx + 1))),
          })),
          runwayTransitions: (arr.runwayTransitions || []).map((rt, rIdx) => ({
            index: rIdx,
            name: 'RWY ' + String(rt.runwayNumber || '') + (rt.runwayDesignation === 1 ? 'L' : rt.runwayDesignation === 2 ? 'R' : rt.runwayDesignation === 3 ? 'C' : ''),
          })),
        }));

        const approaches = (fac.approaches || []).map((appr, idx) => ({
          index: idx,
          name: formatApproachName(appr),
          runway: String(appr.runway || ''),
          transitions: [
            { index: -1, name: 'VECTORS (VTF)' },
            ...(appr.transitions || []).map((tr, tIdx) => ({
              index: tIdx,
              name: String(tr.name || ('IAF ' + (tIdx + 1))),
            })),
          ],
        }));

        const visualRunways = [];
        if (Array.isArray(fac.runways)) {
          for (let i = 0; i < fac.runways.length; i++) {
            const rw = fac.runways[i];
            if (rw.direction) {
              // MSFS FacilityRunway.direction is true heading in degrees (0..360); convert to runway number 1..36
              const priNum = rw.designation
                ? parseInt(String(rw.designation).split('-')[0], 10) || (Math.round(rw.direction / 10) || 36)
                : (rw.direction > 36 ? (Math.round(rw.direction / 10) || 36) : Math.round(rw.direction));
              const secNum = rw.designation && String(rw.designation).includes('-')
                ? parseInt(String(rw.designation).split('-')[1], 10) || (((priNum + 17) % 36) + 1)
                : (((priNum + 17) % 36) + 1);
              visualRunways.push({
                designation: formatRunwayDesig({ direction: priNum, runwayDesignator: rw.designatorCharPrimary }),
                direction: priNum,
                designator: rw.designatorCharPrimary || 0,
              });
              visualRunways.push({
                designation: formatRunwayDesig({ direction: secNum, runwayDesignator: rw.designatorCharSecondary }),
                direction: secNum,
                designator: rw.designatorCharSecondary || 0,
              });
            }
          }
        }

        this._send({
          type: 'WT_PROCEDURES_RESULT',
          requestId: requestId,
          catalog: {
            airportIdent: clean,
            source: 'wtg1000',
            departures: departures,
            arrivals: arrivals,
            approaches: approaches,
            visualRunways: visualRunways,
          },
        });
      } catch (e) {
        this._send({ type: 'WT_PROCEDURES_RESULT', requestId: requestId, catalog: empty });
      }
    }

    _parseWtUid(uid) {
      if (typeof uid !== 'string') return null;
      const m = /^wt_(\d+)_(\d+)_/.exec(uid);
      if (!m) return null;
      return { segIndex: parseInt(m[1], 10), legIndex: parseInt(m[2], 10) };
    }

    async _executeCommand(cmd) {
      const fms = this._fms;
      const bus = this._bus;

      try {
        switch (cmd.type) {
          case 'AFCS_TOGGLE_AP': {
            if (typeof SimVar !== 'undefined') {
              // Exact K-Event executed by the G1000 cockpit bezel AP button (Autopilot.xml: >K:AP_MASTER)
              await SimVar.SetSimVarValue('K:AP_MASTER', 'Number', 0);
            }
            return;
          }

          case 'AFCS_TOGGLE_VNAV': {
            if (bus && typeof bus.getPublisher === 'function') {
              // Exact H-Event handled by WT GarminAPStateManager (garminsdk.js: e === 'AS1000_VNAV_TOGGLE')
              bus.getPublisher().pub('hEvent', 'AS1000_VNAV_TOGGLE', true, false);
            }
            return;
          }

          case 'CDI_CYCLE_SOURCE': {
            if (bus && typeof bus.getPublisher === 'function') {
              if (cmd.source === 'GPS') {
                bus.getPublisher().pub('cdi_src_set', { type: sdk.NavSourceType.Gps, index: 1 }, true, false);
              } else if (cmd.source === 'VOR1' || cmd.source === 'LOC1') {
                bus.getPublisher().pub('cdi_src_set', { type: sdk.NavSourceType.Nav, index: 1 }, true, false);
              } else if (cmd.source === 'VOR2') {
                bus.getPublisher().pub('cdi_src_set', { type: sdk.NavSourceType.Nav, index: 2 }, true, false);
              } else {
                bus.getPublisher().pub('cdi_src_switch', true, true, false);
              }
            }
            return;
          }

          case 'FPL_TOGGLE_OBS': {
            if (typeof SimVar !== 'undefined') {
              await SimVar.SetSimVarValue('K:GPS_OBS', 'Number', 0);
            }
            this._scheduleFplPush(120);
            return;
          }

          case 'FPL_TOGGLE_SUSP': {
            if (bus && typeof bus.getPublisher === 'function') {
              const nextSusp = !this._lnav.isSuspended;
              bus.getPublisher().pub('suspend_sequencing', nextSusp, true, false);
            }
            this._scheduleFplPush(120);
            return;
          }
        }

        if (!fms) return;

        switch (cmd.type) {
          case 'FPL_CLEAR': {
            if (typeof fms.emptyPrimaryFlightPlan === 'function') {
              fms.emptyPrimaryFlightPlan();
            }
            this._cachedProcLabel = null;
            break;
          }

          case 'FPL_INVERT': {
            if (typeof fms.invertFlightplan === 'function') {
              fms.invertFlightplan();
            }
            break;
          }

          case 'FPL_DIRECT_TO':
          case 'SMART_GLIDE_ACTIVATE': {
            const wp = cmd.type === 'SMART_GLIDE_ACTIVATE' ? cmd.airport : cmd.waypoint;
            if (!wp) break;
            const parsed = wp.uid ? this._parseWtUid(wp.uid) : null;
            if (parsed && typeof fms.createDirectToExisting === 'function') {
              if (typeof cmd.inboundCourseDeg === 'number') {
                fms.createDirectToExisting(parsed.segIndex, parsed.legIndex, cmd.inboundCourseDeg);
              } else {
                fms.createDirectToExisting(parsed.segIndex, parsed.legIndex);
              }
            } else {
              const fac = await this._findFacility(fms, wp.ident, wp.lat, wp.lon, cmd.type === 'SMART_GLIDE_ACTIVATE');
              if (fac && typeof fms.createDirectToRandom === 'function') {
                if (typeof cmd.inboundCourseDeg === 'number') {
                  fms.createDirectToRandom(fac, cmd.inboundCourseDeg);
                } else {
                  fms.createDirectToRandom(fac);
                }
              }
            }
            break;
          }

          case 'FPL_APPEND_WAYPOINT':
          case 'FPL_INSERT_WAYPOINT': {
            const wp = cmd.waypoint;
            if (!wp) break;
            const fac = await this._findFacility(fms, wp.ident, wp.lat, wp.lon, wp.kind === 'AIRPORT');
            if (!fac) break;

            const plan = fms.getPrimaryFlightPlan();
            if (!plan) break;

            const isApt =
              wp.kind === 'AIRPORT' ||
              (fac.icao && sdk.ICAO && typeof sdk.ICAO.getFacilityType === 'function' && sdk.ICAO.getFacilityType(fac.icao) === sdk.FacilityType.Airport);

            // Helper to guarantee a valid Enroute segment exists and return the last one
            const ensureEnrouteSegment = () => {
              const enrSegs = [];
              if (typeof plan.segmentsOfType === 'function') {
                const iter = plan.segmentsOfType(sdk.FlightPlanSegmentType.Enroute);
                let step = iter.next();
                while (!step.done) {
                  enrSegs.push(step.value);
                  step = iter.next();
                }
              }
              if (enrSegs.length > 0) return enrSegs[enrSegs.length - 1];
              if (typeof plan.insertSegment === 'function') {
                return plan.insertSegment(1, sdk.FlightPlanSegmentType.Enroute);
              }
              return null;
            };

            if (cmd.type === 'FPL_APPEND_WAYPOINT') {
              if (!plan.originAirport && isApt && typeof fms.setOrigin === 'function') {
                fms.setOrigin(fac);
              } else if (!plan.destinationAirport && isApt && plan.length >= 1 && typeof fms.setDestination === 'function') {
                fms.setDestination(fac);
              } else if (plan.destinationAirport && isApt && typeof fms.setDestination === 'function') {
                // Promote previous destination airport to end of Enroute, then set newly appended airport as Destination
                // so appending KSEA to KAWO -> KPAE produces KAWO -> KPAE -> KSEA!
                if (typeof fms.moveCurrentDestinationLegToEnroute === 'function') {
                  fms.moveCurrentDestinationLegToEnroute();
                } else {
                  const prevDestFac = await this._findFacility(fms, safeIdentFromIcao(plan.destinationAirport), undefined, undefined, true);
                  const enrSeg = ensureEnrouteSegment();
                  if (prevDestFac && enrSeg && typeof fms.insertWaypoint === 'function') {
                    fms.insertWaypoint(enrSeg.segmentIndex, prevDestFac);
                  }
                }
                fms.setDestination(fac);
              } else {
                // Appending a VOR / NDB / FIX (or airport when origin/dest already handled)
                const enrSeg = ensureEnrouteSegment();
                if (enrSeg && typeof fms.insertWaypoint === 'function') {
                  fms.insertWaypoint(enrSeg.segmentIndex, fac);
                }
              }
            } else {
              // FPL_INSERT_WAYPOINT (Insert Before / Insert After)
              const enrSeg = ensureEnrouteSegment();
              if (enrSeg && typeof fms.insertWaypoint === 'function') {
                const rawIdx = typeof cmd.index === 'number' ? cmd.index : enrSeg.offset + enrSeg.legs.length;
                const localIdx = Math.max(0, Math.min(enrSeg.legs.length, rawIdx - enrSeg.offset));
                fms.insertWaypoint(enrSeg.segmentIndex, fac, localIdx);
              }
            }
            break;
          }

          case 'FPL_DELETE_WAYPOINT': {
            const parsed = this._parseWtUid(cmd.uid);
            if (parsed && typeof fms.removeWaypoint === 'function') {
              fms.removeWaypoint(parsed.segIndex, parsed.legIndex);
            }
            break;
          }

          case 'FPL_ACTIVATE_LEG': {
            const snap = this._serializeFlightPlan(fms);
            const target = snap.waypoints[cmd.index];
            if (target && typeof target.wtSegIndex === 'number' && typeof target.wtLegIndex === 'number' && typeof fms.activateLeg === 'function') {
              fms.activateLeg(target.wtSegIndex, target.wtLegIndex);
            }
            break;
          }

          case 'FPL_SET_ALT_CONSTRAINT': {
            const parsed = this._parseWtUid(cmd.uid);
            if (parsed && typeof fms.setUserConstraint === 'function') {
              fms.setUserConstraint(parsed.segIndex, parsed.legIndex, cmd.altitudeFt !== null ? cmd.altitudeFt : undefined);
            }
            break;
          }

          case 'FPL_LOAD_WT_PROCEDURE': {
            const clean = String(cmd.airportIdent || '').trim().toUpperCase();
            const fac = this._cachedAptFacs[clean] || (await this._findFacility(fms, clean, undefined, undefined, true));
            if (!fac) break;

            if (cmd.kind === 'DEPARTURE' && typeof fms.insertDeparture === 'function') {
              await Promise.resolve(
                fms.insertDeparture(
                  fac,
                  cmd.procIndex,
                  cmd.runwayIndex !== undefined ? cmd.runwayIndex : -1,
                  cmd.transitionIndex !== undefined ? cmd.transitionIndex : -1
                )
              );
              const dep = fac.departures && fac.departures[cmd.procIndex];
              this._cachedProcLabel = clean + ' ' + (dep ? dep.name : 'DEP');
            } else if (cmd.kind === 'ARRIVAL' && typeof fms.insertArrival === 'function') {
              await Promise.resolve(
                fms.insertArrival(
                  fac,
                  cmd.procIndex,
                  cmd.runwayIndex !== undefined ? cmd.runwayIndex : -1,
                  cmd.transitionIndex !== undefined ? cmd.transitionIndex : -1
                )
              );
              const arr = fac.arrivals && fac.arrivals[cmd.procIndex];
              this._cachedProcLabel = clean + ' ' + (arr ? arr.name : 'ARR');
            } else if (cmd.kind === 'APPROACH' && typeof fms.insertApproach === 'function') {
              // Calls public fms.insertApproach — automatically invokes wtg1000-nxi-enhancements'
              // missed-approach procedure-load fix if installed!
              if (cmd.procIndex >= 0) {
                await Promise.resolve(
                  fms.insertApproach(
                    fac,
                    cmd.procIndex,
                    cmd.transitionIndex !== undefined ? cmd.transitionIndex : -1,
                    undefined,
                    undefined,
                    false,
                    false
                  )
                );
                const appr = fac.approaches && fac.approaches[cmd.procIndex];
                this._cachedProcLabel = clean + ' ' + (appr ? formatApproachName(appr) : 'APPROACH');
              } else if (cmd.visualRunwayNumber !== undefined) {
                await Promise.resolve(
                  fms.insertApproach(
                    fac,
                    -1,
                    -1,
                    cmd.visualRunwayNumber,
                    cmd.visualRunwayDesignator || 0,
                    false,
                    false
                  )
                );
                this._cachedProcLabel = clean + ' VIS RWY ' + formatRunwayDesig({ direction: cmd.visualRunwayNumber, runwayDesignator: cmd.visualRunwayDesignator || 0 });
              }
              if (cmd.vtf && typeof fms.activateVtf === 'function') {
                await Promise.resolve(fms.activateVtf());
              } else if (cmd.activate && typeof fms.activateApproach === 'function') {
                await Promise.resolve(fms.activateApproach());
              }
            }
            break;
          }

          case 'FPL_ACTIVATE_VTF': {
            if (typeof fms.activateVtf === 'function') {
              fms.activateVtf();
            }
            break;
          }

          case 'FPL_ACTIVATE_MISSED_APPROACH': {
            // Auto-switch CDI to GPS when activating Missed Approach from an ILS/VOR approach (Garmin AXIS Guide 190-03123)
            if (this._cdiSource !== 'GPS' && bus && typeof bus.getPublisher === 'function') {
              bus.getPublisher().pub('cdi_src_set', { type: sdk.NavSourceType.Gps, index: 1 }, true, false);
              await new Promise((r) => setTimeout(r, 80));
            }
            // Also unsuspend sequencing when already suspended at MAP (e.g. RW16R with FMS SUSP)
            if (bus && typeof bus.getPublisher === 'function') {
              bus.getPublisher().pub('suspend_sequencing', false, true, false);
            }
            if (typeof fms.activateMissedApproach === 'function') {
              fms.activateMissedApproach();
            }
            break;
          }

          case 'FPL_SET_HOLD': {
            const parsed = this._parseWtUid(cmd.uid);
            if (parsed && typeof fms.insertHold === 'function') {
              const plan = fms.getPrimaryFlightPlan();
              const seg = plan && plan.tryGetSegment(parsed.segIndex);
              const legDef = seg && seg.legs[parsed.legIndex];
              if (legDef && legDef.leg && legDef.leg.fixIcao) {
                const holdLeg = sdk.FlightPlan.createLeg({
                  type: sdk.LegType.HM,
                  fixIcao: legDef.leg.fixIcao,
                  course: cmd.inboundCourseDeg || 360,
                  turnDirection: cmd.turnDirection === 'L' ? 1 : 2,
                  distance: (cmd.legDistNm || 4.0) * 1852,
                  distanceMinutes: false,
                });
                // WT garminsdk Fms.insertHold(planIndex, segmentIndex, segmentLegIndex, holdLeg)
                fms.insertHold(0, parsed.segIndex, parsed.legIndex, holdLeg);
              }
            }
            break;
          }

          case 'FPL_EXIT_HOLD': {
            if (bus && typeof bus.getPublisher === 'function') {
              bus.getPublisher().pub('suspend_sequencing', false, true, false);
            }
            break;
          }
        }

        this._scheduleFplPush(120);
      } catch (e) {
        console.error('GarminAxisWtBridgePlugin: _executeCommand error', cmd.type, e);
      }
    }
  }

  sdk.registerPlugin(GarminAxisWtBridgePlugin);
})();
