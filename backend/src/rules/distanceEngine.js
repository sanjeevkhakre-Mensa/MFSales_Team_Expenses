const prisma = require('../utils/prisma');

// Pluggable routing provider. Swap DISTANCE_PROVIDER=google|mapbox and supply the matching
// API key to go live. With no key configured (or DISTANCE_PROVIDER=none) the system never
// fabricates a distance — it reports DISTANCE NOT VERIFIED and leaves claimed KM unchecked
// rather than silently approving it (spec sections 32/35).
async function callRoutingProvider(fromCity, toCity) {
  const provider = process.env.DISTANCE_PROVIDER || 'none';

  if (provider === 'google' && process.env.GOOGLE_MAPS_API_KEY) {
    return callGoogle(fromCity, toCity);
  }
  if (provider === 'mapbox' && process.env.MAPBOX_ACCESS_TOKEN) {
    return callMapbox(fromCity, toCity);
  }
  return null; // not verified
}

async function callGoogle(fromCity, toCity) {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  const origin = `${fromCity.latitude},${fromCity.longitude}`;
  const destination = `${toCity.latitude},${toCity.longitude}`;
  const url = `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${origin}&destinations=${destination}&key=${key}`;
  const res = await fetch(url);
  const data = await res.json();
  const element = data?.rows?.[0]?.elements?.[0];
  if (!element || element.status !== 'OK') return null;
  return { distanceKm: element.distance.value / 1000, provider: 'google' };
}

async function callMapbox(fromCity, toCity) {
  const token = process.env.MAPBOX_ACCESS_TOKEN;
  const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${fromCity.longitude},${fromCity.latitude};${toCity.longitude},${toCity.latitude}?access_token=${token}`;
  const res = await fetch(url);
  const data = await res.json();
  const route = data?.routes?.[0];
  if (!route) return null;
  return { distanceKm: route.distance / 1000, provider: 'mapbox' };
}

// Returns { distanceKm, provider, status } — status is VERIFIED or NOT_VERIFIED.
// Reuses a cached from→to lookup indefinitely (routes between two fixed cities don't
// change often enough to justify re-billing the routing API on every claim — spec 33).
async function getDistance(fromCityId, toCityId) {
  if (fromCityId === toCityId) {
    return { distanceKm: 0, provider: 'SAME_CITY', status: 'VERIFIED' };
  }

  const cached = await prisma.distanceCache.findUnique({
    where: { fromCityId_toCityId: { fromCityId, toCityId } },
  });
  if (cached) {
    return { distanceKm: Number(cached.distanceKm), provider: cached.provider, status: 'VERIFIED' };
  }

  const [fromCity, toCity] = await Promise.all([
    prisma.city.findUnique({ where: { id: fromCityId } }),
    prisma.city.findUnique({ where: { id: toCityId } }),
  ]);

  if (!fromCity?.latitude || !toCity?.latitude) {
    return { distanceKm: null, provider: null, status: 'NOT_VERIFIED' };
  }

  const result = await callRoutingProvider(fromCity, toCity);
  if (!result) {
    return { distanceKm: null, provider: null, status: 'NOT_VERIFIED' };
  }

  await prisma.distanceCache.create({
    data: {
      fromCityId,
      toCityId,
      distanceKm: result.distanceKm,
      provider: result.provider,
      fromLat: fromCity.latitude,
      fromLng: fromCity.longitude,
      toLat: toCity.latitude,
      toLng: toCity.longitude,
      status: 'VERIFIED',
    },
  });

  return { distanceKm: result.distanceKm, provider: result.provider, status: 'VERIFIED' };
}

// Compares claimed vs system KM against a configurable tolerance percent.
function evaluateVariance(claimedKm, systemKm, tolerancePercent) {
  if (systemKm === null || systemKm === undefined) {
    return { varianceKm: null, variancePct: null, status: 'NOT_VERIFIED' };
  }
  if (systemKm === 0) {
    const varianceKm = claimedKm - systemKm;
    return { varianceKm, variancePct: claimedKm === 0 ? 0 : null, status: claimedKm === 0 ? 'PASS' : 'CRITICAL' };
  }

  const varianceKm = claimedKm - systemKm;
  const variancePct = (varianceKm / systemKm) * 100;

  let status;
  if (Math.abs(variancePct) <= tolerancePercent) status = 'PASS';
  else if (Math.abs(variancePct) <= tolerancePercent * 2) status = 'WARNING';
  else status = 'DEDUCTION_REVIEW';

  return { varianceKm, variancePct, status };
}

module.exports = { getDistance, evaluateVariance };
