import type { WorldAirport } from '@axis/protocol';
import { greatCircleDistNm, initialBearingDeg } from '../fms/flightPlanEngine.js';

export interface SmartGlideCandidate {
  airport: WorldAirport;
  distNm: number;
  brgDeg: number;
  maxGlideRangeNm: number;
  marginFt: number; // Estimated arrival altitude above airport elevation (+ means reachable!)
  reachable: boolean;
  score: number;
}

export interface SmartGlideInput {
  acLat: number;
  acLon: number;
  acAltFt: number;
  bestGlideKt: number;
  glideRatio: number; // e.g., 9.0 for C172 / C182
  windDirTrueDeg: number;
  windSpeedKt: number;
  airports: WorldAirport[];
}

const NM_TO_FT = 6076.115;

/**
 * Evaluates all nearby airports by wind-adjusted glide range, arrival altitude
 * margin, runway length, and towered status — matching Garmin Smart Glide™ logic.
 */
export function evaluateSmartGlideAirports(input: SmartGlideInput): SmartGlideCandidate[] {
  const results: SmartGlideCandidate[] = [];

  for (const apt of input.airports) {
    if (apt.type === 'heliport') continue;
    const distNm = greatCircleDistNm(input.acLat, input.acLon, apt.lat, apt.lon);
    const brgDeg = initialBearingDeg(input.acLat, input.acLon, apt.lat, apt.lon);

    // Wind component along track toward airport (positive = tailwind, negative = headwind)
    const windFromRad = (input.windDirTrueDeg * Math.PI) / 180;
    const courseRad = (brgDeg * Math.PI) / 180;
    const headwindKt = input.windSpeedKt * Math.cos(windFromRad - courseRad);
    const effGsKt = Math.max(20, input.bestGlideKt - headwindKt);
    const effGlideRatio = input.glideRatio * (effGsKt / Math.max(30, input.bestGlideKt));

    const altAboveFieldFt = input.acAltFt - (apt.elevFt || 0);
    const maxGlideRangeNm = Math.max(0, (altAboveFieldFt / NM_TO_FT) * effGlideRatio);
    const altNeededFt = (distNm * NM_TO_FT) / Math.max(1, effGlideRatio);
    const marginFt = Math.round(altAboveFieldFt - altNeededFt);
    const reachable = marginFt >= 300; // 300 ft pattern/maneuvering safety margin

    // Score: strongly prefer reachable airports with generous margin & longer runways
    const rwyBonus = Math.min(400, (apt.longestRunwayFt || 2000) / 15);
    const towerBonus = apt.towered ? 120 : 0;
    const score = (reachable ? 5000 : 0) + marginFt * 0.5 + rwyBonus + towerBonus - distNm * 60;

    results.push({
      airport: apt,
      distNm: Number(distNm.toFixed(1)),
      brgDeg: Math.round(brgDeg),
      maxGlideRangeNm: Number(maxGlideRangeNm.toFixed(1)),
      marginFt,
      reachable,
      score,
    });
  }

  results.sort((a, b) => b.score - a.score);
  return results;
}
