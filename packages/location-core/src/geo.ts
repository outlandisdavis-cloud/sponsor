import type { Fix, LatLng } from './types.ts';

const EARTH_RADIUS_M = 6_371_008.8;

export function isValidLatLng(value: LatLng): boolean {
  return (
    Number.isFinite(value.lat) &&
    Number.isFinite(value.lng) &&
    value.lat >= -90 &&
    value.lat <= 90 &&
    value.lng >= -180 &&
    value.lng <= 180
  );
}

export function isValidFix(fix: Fix): boolean {
  return (
    isValidLatLng(fix) &&
    Number.isFinite(fix.accuracyM) &&
    fix.accuracyM >= 0 &&
    Number.isFinite(fix.ts)
  );
}

/** Normalize a longitude delta into (-180, 180]. */
function normalizeLngDelta(delta: number): number {
  return ((((delta + 540) % 360) + 360) % 360) - 180;
}

/**
 * Great-circle distance in metres.
 * Handles the antimeridian correctly, which the naive formula does not.
 */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const phi1 = (a.lat * Math.PI) / 180;
  const phi2 = (b.lat * Math.PI) / 180;
  const dPhi = ((b.lat - a.lat) * Math.PI) / 180;
  const dLambda = (normalizeLngDelta(b.lng - a.lng) * Math.PI) / 180;

  const sinPhi = Math.sin(dPhi / 2);
  const sinLambda = Math.sin(dLambda / 2);

  const h =
    sinPhi * sinPhi + Math.cos(phi1) * Math.cos(phi2) * sinLambda * sinLambda;

  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}
