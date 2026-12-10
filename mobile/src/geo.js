// Rough arrival estimate: straight-line distance, a road factor, and an average city speed.
// It is an estimate only; it does not use live traffic or real routing.
const ROAD_FACTOR = 1.3;
const CITY_SPEED_KMH = 30;

export function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function etaMinutes(from, to) {
  if (!from || !to || [from.latitude, from.longitude, to.latitude, to.longitude].some((v) => typeof v !== 'number' || Number.isNaN(v))) return null;
  return Math.max(1, Math.round(((distanceKm(from, to) * ROAD_FACTOR) / CITY_SPEED_KMH) * 60));
}
