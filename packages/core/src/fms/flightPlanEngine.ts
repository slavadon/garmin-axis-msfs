import {
  type CdiPhase,
  type FlightPlanState,
  type FplWaypoint,
  type FplWaypointInput,
  type HoldEntryType,
  type SimTelemetry,
  createEmptyFlightPlan,
} from '@axis/protocol';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EARTH_RADIUS_NM = 3440.065;
const NM_TO_FT = 6076.115;

export function wrapDeg360(deg: number): number {
  const n = ((deg % 360) + 360) % 360;
  return n === 0 ? 360 : n;
}

export function signedAngleDiffDeg(targetDeg: number, sourceDeg: number): number {
  let d = ((targetDeg - sourceDeg + 540) % 360) - 180;
  if (d < -180) d += 360;
  return d;
}

export function greatCircleDistNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const phi1 = lat1 * DEG2RAD;
  const phi2 = lat2 * DEG2RAD;
  const dPhi = (lat2 - lat1) * DEG2RAD;
  const dLam = (lon2 - lon1) * DEG2RAD;
  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLam / 2) * Math.sin(dLam / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_NM * c;
}

export function initialBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const phi1 = lat1 * DEG2RAD;
  const phi2 = lat2 * DEG2RAD;
  const dLam = (lon2 - lon1) * DEG2RAD;
  const y = Math.sin(dLam) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLam);
  return wrapDeg360(Math.atan2(y, x) * RAD2DEG);
}

/**
 * Exact spherical cross-track error in NM from leg (from -> to) to aircraft position.
 * Positive = aircraft is RIGHT of course (needle deflects LEFT to fly back to course).
 * Negative = aircraft is LEFT of course (needle deflects RIGHT).
 */
export function crossTrackErrorNm(
  fromLat: number,
  fromLon: number,
  toLat: number,
  toLon: number,
  acLat: number,
  acLon: number
): number {
  const d13 = greatCircleDistNm(fromLat, fromLon, acLat, acLon) / EARTH_RADIUS_NM;
  const theta13 = initialBearingDeg(fromLat, fromLon, acLat, acLon) * DEG2RAD;
  const theta12 = initialBearingDeg(fromLat, fromLon, toLat, toLon) * DEG2RAD;
  return Math.asin(Math.max(-1, Math.min(1, Math.sin(d13) * Math.sin(theta13 - theta12)))) * EARTH_RADIUS_NM;
}

/**
 * Projects a point offset by distance (NM) and true bearing (deg) from (lat, lon).
 */
export function destinationPoint(
  lat: number,
  lon: number,
  distNm: number,
  bearingDeg: number
): { lat: number; lon: number } {
  const delta = distNm / EARTH_RADIUS_NM;
  const theta = bearingDeg * DEG2RAD;
  const phi1 = lat * DEG2RAD;
  const lam1 = lon * DEG2RAD;

  const sinPhi2 = Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(theta);
  const phi2 = Math.asin(Math.max(-1, Math.min(1, sinPhi2)));
  const lam2 =
    lam1 +
    Math.atan2(
      Math.sin(theta) * Math.sin(delta) * Math.cos(phi1),
      Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2)
    );
  return { lat: phi2 * RAD2DEG, lon: ((lam2 * RAD2DEG + 540) % 360) - 180 };
}

/**
 * FAA AIM 5-3-8 Holding Pattern Entry Sector Calculator.
 */
export function computeHoldEntry(
  aircraftTrackDeg: number,
  inboundCourseDeg: number,
  turnDirection: 'R' | 'L'
): HoldEntryType {
  const rel = signedAngleDiffDeg(aircraftTrackDeg, inboundCourseDeg);
  if (turnDirection === 'R') {
    if (rel >= -70 && rel <= 110) return 'DIRECT';
    if (rel > 110 || rel === -180) return 'TEARDROP';
    return 'PARALLEL';
  }
  // Left-hand non-standard holding pattern
  if (rel >= -110 && rel <= 70) return 'DIRECT';
  if (rel < -110 || rel === 180) return 'TEARDROP';
  return 'PARALLEL';
}

/**
 * Pure TypeScript Garmin AXIS IFR/VFR Flight Plan & VNAV Navigation Engine.
 */
export class FlightPlanEngine {
  private state: FlightPlanState = createEmptyFlightPlan();
  private uidCounter = 1;

  public getState(): FlightPlanState {
    return this.state;
  }

  private makeWaypoint(input: FplWaypointInput): FplWaypoint {
    const uid = `wpt_${this.uidCounter++}`;
    return {
      ...input,
      uid,
      altitudeConstraintFt: input.altitudeConstraintFt ?? null,
      legRole: input.legRole ?? 'ENROUTE',
      dtkDeg: null,
      legDistNm: null,
      cumDistNm: null,
      eteSec: null,
      etaMs: null,
    };
  }

  public directTo(
    waypoint: FplWaypointInput,
    acLat: number,
    acLon: number,
    inboundCourseDeg?: number
  ): FlightPlanState {
    const existingIdx = this.state.waypoints.findIndex(
      (w) => w.ident === waypoint.ident && greatCircleDistNm(w.lat, w.lon, waypoint.lat, waypoint.lon) < 0.2
    );

    let targetIdx: number;
    if (existingIdx >= 0) {
      targetIdx = existingIdx;
    } else {
      const wp = this.makeWaypoint(waypoint);
      this.state.waypoints = [wp];
      targetIdx = 0;
    }

    this.state.activeLegIndex = targetIdx;
    this.state.isDirectTo = true;
    this.state.obsActive = false;
    this.state.suspended = false;

    if (typeof inboundCourseDeg === 'number' && Number.isFinite(inboundCourseDeg)) {
      const wp = this.state.waypoints[targetIdx];
      const recip = wrapDeg360(inboundCourseDeg + 180);
      this.state.directToOrigin = destinationPoint(wp.lat, wp.lon, 50, recip);
    } else {
      this.state.directToOrigin = { lat: acLat, lon: acLon };
    }
    return this.state;
  }

  public appendWaypoint(waypoint: FplWaypointInput, acLat: number, acLon: number): FlightPlanState {
    const wp = this.makeWaypoint(waypoint);
    this.state.waypoints.push(wp);
    if (this.state.waypoints.length === 1) {
      this.state.activeLegIndex = 0;
      this.state.isDirectTo = true;
      this.state.directToOrigin = { lat: acLat, lon: acLon };
    } else if (
      this.state.waypoints.length === 2 &&
      this.state.activeLegIndex === 0 &&
      greatCircleDistNm(acLat, acLon, this.state.waypoints[0].lat, this.state.waypoints[0].lon) < 5.0
    ) {
      // Departure airport -> first enroute leg activates automatically
      this.state.activeLegIndex = 1;
      this.state.isDirectTo = false;
      this.state.directToOrigin = null;
    } else if (this.state.activeLegIndex < 0) {
      this.state.activeLegIndex = 1;
      this.state.isDirectTo = false;
      this.state.directToOrigin = null;
    }
    return this.state;
  }

  public insertWaypoint(index: number, waypoint: FplWaypointInput, acLat: number, acLon: number): FlightPlanState {
    const clamped = Math.max(0, Math.min(this.state.waypoints.length, index));
    const wp = this.makeWaypoint(waypoint);
    this.state.waypoints.splice(clamped, 0, wp);
    if (this.state.activeLegIndex < 0) {
      this.state.activeLegIndex = this.state.waypoints.length > 1 ? 1 : 0;
      this.state.isDirectTo = this.state.waypoints.length === 1;
      this.state.directToOrigin = this.state.isDirectTo ? { lat: acLat, lon: acLon } : null;
    } else if (clamped <= this.state.activeLegIndex) {
      this.state.activeLegIndex += 1;
    }
    return this.state;
  }

  public deleteWaypoint(uid: string): FlightPlanState {
    const idx = this.state.waypoints.findIndex((w) => w.uid === uid);
    if (idx < 0) return this.state;
    this.state.waypoints.splice(idx, 1);

    if (this.state.waypoints.length === 0) {
      this.state = createEmptyFlightPlan();
      return this.state;
    }
    if (idx < this.state.activeLegIndex) {
      this.state.activeLegIndex -= 1;
    } else if (idx === this.state.activeLegIndex) {
      this.state.activeLegIndex = Math.min(this.state.activeLegIndex, this.state.waypoints.length - 1);
    }
    return this.state;
  }

  public activateLeg(index: number, acLat: number, acLon: number): FlightPlanState {
    if (index < 0 || index >= this.state.waypoints.length) return this.state;
    this.state.activeLegIndex = index;
    this.state.obsActive = false;
    this.state.suspended = false;
    if (index === 0) {
      this.state.isDirectTo = true;
      this.state.directToOrigin = { lat: acLat, lon: acLon };
    } else {
      this.state.isDirectTo = false;
      this.state.directToOrigin = null;
    }
    return this.state;
  }

  public setAltitudeConstraint(uid: string, altitudeFt: number | null): FlightPlanState {
    const wp = this.state.waypoints.find((w) => w.uid === uid);
    if (wp) {
      wp.altitudeConstraintFt = altitudeFt !== null ? Math.max(0, Math.round(altitudeFt / 100) * 100) : null;
    }
    return this.state;
  }

  public invert(): FlightPlanState {
    if (this.state.waypoints.length < 2) return this.state;
    this.state.waypoints.reverse();
    this.state.activeLegIndex = 1;
    this.state.isDirectTo = false;
    this.state.directToOrigin = null;
    this.state.obsActive = false;
    return this.state;
  }

  public clear(): FlightPlanState {
    this.state = createEmptyFlightPlan();
    return this.state;
  }

  public toggleObs(currentCourseDeg: number): FlightPlanState {
    if (this.state.activeLegIndex < 0) return this.state;
    this.state.obsActive = !this.state.obsActive;
    if (this.state.obsActive) {
      this.state.obsCourseDeg = wrapDeg360(
        this.state.nav.dtkDeg ?? currentCourseDeg
      );
    }
    return this.state;
  }

  public setObsCourse(courseDeg: number): void {
    this.state.obsCourseDeg = wrapDeg360(courseDeg);
  }

  public toggleSusp(): FlightPlanState {
    this.state.suspended = !this.state.suspended;
    return this.state;
  }

  public setHold(
    uid: string,
    inboundCourseDeg: number,
    turnDirection: 'R' | 'L',
    legDistNm = 4.0,
    aircraftTrackDeg = 360
  ): FlightPlanState {
    const wp = this.state.waypoints.find((w) => w.uid === uid);
    if (!wp) return this.state;
    const inbound = wrapDeg360(inboundCourseDeg);
    this.state.hold = {
      waypointUid: wp.uid,
      ident: wp.ident,
      lat: wp.lat,
      lon: wp.lon,
      inboundCourseDeg: inbound,
      turnDirection,
      legDistNm: Math.max(1.0, Math.min(20.0, legDistNm)),
      entryType: computeHoldEntry(aircraftTrackDeg, inbound, turnDirection),
      active: true,
    };
    this.state.suspended = true;
    return this.state;
  }

  public exitHold(): FlightPlanState {
    this.state.hold = null;
    this.state.suspended = false;
    return this.state;
  }

  public loadProcedure(
    procedureName: string,
    waypoints: FplWaypointInput[],
    acLat: number,
    acLon: number,
    activate = false
  ): FlightPlanState {
    if (waypoints.length === 0) return this.state;
    // Strip any previously loaded approach/procedure waypoints
    this.state.waypoints = this.state.waypoints.filter((w) => w.legRole === 'ENROUTE');
    const startIdx = this.state.waypoints.length;
    for (const input of waypoints) {
      this.state.waypoints.push(this.makeWaypoint(input));
    }
    this.state.activeProcedureName = procedureName;
    if (activate || this.state.activeLegIndex < 0) {
      this.state.activeLegIndex = startIdx;
      this.state.isDirectTo = true;
      this.state.directToOrigin = { lat: acLat, lon: acLon };
      this.state.obsActive = false;
      this.state.suspended = false;
    }
    return this.state;
  }

  /**
   * Updates 50 Hz spherical leg guidance, automatic fly-by leg sequencing,
   * CDI RNP scaling, and VNAV TOD / VSR / VDEV vertical deviation.
   */
  public update(telemetry: SimTelemetry, serverTimeMs: number): FlightPlanState {
    const wpts = this.state.waypoints;
    if (wpts.length === 0 || this.state.activeLegIndex < 0 || this.state.activeLegIndex >= wpts.length) {
      this.state.nav = createEmptyFlightPlan().nav;
      return this.state;
    }

    const acLat = telemetry.latDeg;
    const acLon = telemetry.lonDeg;
    const gsKt = telemetry.groundSpeedKt;
    const activeIdx = this.state.activeLegIndex;
    const toWp = wpts[activeIdx];

    // Determine FROM coordinates for current leg
    let fromLat: number;
    let fromLon: number;
    let fromIdent: string | null = null;

    if (this.state.obsActive) {
      const recip = wrapDeg360(this.state.obsCourseDeg + 180);
      const pseudoFrom = destinationPoint(toWp.lat, toWp.lon, 50, recip);
      fromLat = pseudoFrom.lat;
      fromLon = pseudoFrom.lon;
      fromIdent = 'OBS';
    } else if (this.state.isDirectTo && this.state.directToOrigin) {
      fromLat = this.state.directToOrigin.lat;
      fromLon = this.state.directToOrigin.lon;
      fromIdent = 'D→';
    } else if (activeIdx > 0) {
      fromLat = wpts[activeIdx - 1].lat;
      fromLon = wpts[activeIdx - 1].lon;
      fromIdent = wpts[activeIdx - 1].ident;
    } else {
      fromLat = acLat;
      fromLon = acLon;
      fromIdent = 'D→';
    }

    const disNm = greatCircleDistNm(acLat, acLon, toWp.lat, toWp.lon);
    const brgDeg = initialBearingDeg(acLat, acLon, toWp.lat, toWp.lon);
    const dtkDeg = this.state.obsActive
      ? this.state.obsCourseDeg
      : greatCircleDistNm(fromLat, fromLon, toWp.lat, toWp.lon) > 0.05
        ? initialBearingDeg(fromLat, fromLon, toWp.lat, toWp.lon)
        : brgDeg;

    const xtkNm =
      greatCircleDistNm(fromLat, fromLon, toWp.lat, toWp.lon) > 0.05
        ? crossTrackErrorNm(fromLat, fromLon, toWp.lat, toWp.lon, acLat, acLon)
        : 0;

    // TO/FROM flag check
    const brgDiff = Math.abs(signedAngleDiffDeg(brgDeg, dtkDeg));
    const toFrom: 'TO' | 'FROM' = brgDiff <= 90 ? 'TO' : 'FROM';

    // Automatic fly-by leg sequencing (Guide §5.4 "When Does Turn Anticipation Begin?")
    if (
      !this.state.obsActive &&
      !this.state.suspended &&
      !telemetry.onGround &&
      gsKt > 35 &&
      activeIdx < wpts.length - 1
    ) {
      const nextWp = wpts[activeIdx + 1];
      const nextDtk = initialBearingDeg(toWp.lat, toWp.lon, nextWp.lat, nextWp.lon);
      const turnAngleDeg = Math.min(110, Math.abs(signedAngleDiffDeg(nextDtk, dtkDeg)));
      // Standard-rate turn radius R (NM) = (V_kt / (60 * pi * 3)) ≈ V_kt / 565, or 20° bank R = V^2 / (68626 * tan(20°))
      const turnRadiusNm = Math.max(0.25, (gsKt * gsKt) / (68626 * Math.tan(20 * DEG2RAD)));
      const turnAnticNm = Math.min(4.0, Math.max(0.2, turnRadiusNm * Math.tan((turnAngleDeg * 0.5) * DEG2RAD)));

      const passedFix = toFrom === 'FROM' && disNm < 1.0;
      const withinAnticipation = disNm <= turnAnticNm && toWp.legRole !== 'MAP';

      if (passedFix || withinAnticipation) {
        if (toWp.legRole === 'MAP') {
          // Garmin suspends automatic sequencing at MAP until pilot presses SUSP / Missed Approach
          this.state.suspended = true;
        } else {
          this.state.activeLegIndex = activeIdx + 1;
          this.state.isDirectTo = false;
          this.state.directToOrigin = null;
          return this.update(telemetry, serverTimeMs);
        }
      }
    }

    // CDI Phase & RNP full-scale deflection (ENR 2.0 NM, TERM 1.0 NM, LNAV/LPV 0.3 NM)
    let cdiPhase: CdiPhase = 'ENR';
    let rnpNm = 2.0;
    if (toWp.legRole === 'FAF' || toWp.legRole === 'MAP') {
      cdiPhase = toWp.legRole === 'MAP' ? 'LPV' : 'LNAV';
      rnpNm = 0.3;
    } else if (toWp.legRole === 'IAF' || toWp.legRole === 'IF' || disNm < 30) {
      cdiPhase = 'TERM';
      rnpNm = 1.0;
    }

    // CDI deflection (-1..+1): if aircraft is RIGHT of course (+xtkNm), needle deflects LEFT (-)
    const cdiDeflection = Math.max(-1, Math.min(1, -xtkNm / rnpNm));

    // Recompute per-waypoint DTK / DIS / CUM DIS / ETE / ETA
    let cumDist = 0;
    const effGs = gsKt >= 25 ? gsKt : null;

    for (let i = 0; i < wpts.length; i++) {
      const w = wpts[i];
      if (i < activeIdx) {
        w.dtkDeg = i > 0 ? Math.round(initialBearingDeg(wpts[i - 1].lat, wpts[i - 1].lon, w.lat, w.lon)) : null;
        w.legDistNm = i > 0 ? Number(greatCircleDistNm(wpts[i - 1].lat, wpts[i - 1].lon, w.lat, w.lon).toFixed(1)) : null;
        w.cumDistNm = null;
        w.eteSec = null;
        w.etaMs = null;
      } else if (i === activeIdx) {
        w.dtkDeg = Math.round(dtkDeg);
        w.legDistNm = Number(disNm.toFixed(1));
        cumDist = disNm;
        w.cumDistNm = Number(cumDist.toFixed(1));
        w.eteSec = effGs ? Math.round((cumDist / effGs) * 3600) : null;
        w.etaMs = w.eteSec !== null ? serverTimeMs + w.eteSec * 1000 : null;
      } else {
        const prev = wpts[i - 1];
        const segDist = greatCircleDistNm(prev.lat, prev.lon, w.lat, w.lon);
        w.dtkDeg = Math.round(initialBearingDeg(prev.lat, prev.lon, w.lat, w.lon));
        w.legDistNm = Number(segDist.toFixed(1));
        cumDist += segDist;
        w.cumDistNm = Number(cumDist.toFixed(1));
        w.eteSec = effGs ? Math.round((cumDist / effGs) * 3600) : null;
        w.etaMs = w.eteSec !== null ? serverTimeMs + w.eteSec * 1000 : null;
      }
    }

    // VNAV Descent Profile Math (next waypoint at or ahead of activeLegIndex with altitudeConstraintFt)
    const fpaDeg = -3.0;
    const ftPerNm = Math.tan(Math.abs(fpaDeg) * DEG2RAD) * NM_TO_FT; // ~318.4 ft/NM for 3.0°
    let nextConstraintIdent: string | null = null;
    let nextConstraintAltFt: number | null = null;
    let todDistNm: number | null = null;
    let vsrFpm: number | null = null;
    let vertDevFt: number | null = null;
    let vdiDeflection: number | null = null;

    for (let i = activeIdx; i < wpts.length; i++) {
      const w = wpts[i];
      if (w.altitudeConstraintFt !== null && w.cumDistNm !== null) {
        nextConstraintIdent = w.ident;
        nextConstraintAltFt = w.altitudeConstraintFt;
        const altToLoseFt = telemetry.indicatedAltFt - w.altitudeConstraintFt;
        const distToWptNm = Math.max(0.05, w.cumDistNm);
        if (altToLoseFt > 50) {
          const descentDistNeededNm = altToLoseFt / ftPerNm;
          todDistNm = Number((distToWptNm - descentDistNeededNm).toFixed(1));
        } else {
          todDistNm = null;
        }

        // Target altitude along the -3° path ending at w.altitudeConstraintFt
        const isApproachLeg = toWp.legRole === 'FAF' || toWp.legRole === 'MAP';
        const vnavDescentActive = (altToLoseFt > 50 && todDistNm !== null && todDistNm <= 5.0) || (isApproachLeg && !telemetry.onGround);

        if (vnavDescentActive) {
          const targetPathAltFt = w.altitudeConstraintFt + distToWptNm * ftPerNm;
          vertDevFt = Math.round(telemetry.indicatedAltFt - targetPathAltFt);

          // Required VS to make the constraint at current GS
          if (effGs && distToWptNm > 0.1) {
            const timeMin = (distToWptNm / effGs) * 60;
            vsrFpm = Math.round((w.altitudeConstraintFt - telemetry.indicatedAltFt) / timeMin);
          }

          const fullScaleFt = toWp.legRole === 'MAP' ? 250 : 500;
          // Positive vertDevFt (above path) -> VDI diamond moves DOWN (-1)
          vdiDeflection = Math.max(-1, Math.min(1, -vertDevFt / fullScaleFt));
        }
        break;
      }
    }

    const activeEteSec = effGs ? Math.round((disNm / effGs) * 3600) : null;
    this.state.nav = {
      activeIdent: toWp.ident,
      fromIdent,
      dtkDeg: Math.round(dtkDeg),
      brgDeg: Math.round(brgDeg),
      disNm: Number(disNm.toFixed(1)),
      xtkNm: Number(xtkNm.toFixed(2)),
      cdiDeflection,
      rnpNm,
      cdiPhase,
      toFrom,
      eteSec: activeEteSec,
      etaMs: activeEteSec !== null ? serverTimeMs + activeEteSec * 1000 : null,
      nextConstraintIdent,
      nextConstraintAltFt,
      todDistNm,
      vsrFpm,
      vertDevFt,
      vdiDeflection,
      fpaDeg,
    };

    return this.state;
  }
}
