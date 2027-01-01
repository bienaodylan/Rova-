import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTaxiMaximum, generateAuthoritativeQuote } from '../engines/pricingEngine.ts';
import type { RouteEstimate } from '../engines/geospatialEngine.ts';

const route = (distanceKm: number, durationMin: number): RouteEstimate => ({
  distanceKm, durationMin, straightLineKm: distanceKm, distanceSource: 'google_routes', isFallbackEstimate: false, geometry: [],
});
const quote = (km: number, min: number, extra = {}) => {
  const r = generateAuthoritativeQuote({
    pickup: { lat: 5.39558, lng: -3.97702 },
    stops: [{ lat: 5.41098, lng: -3.98337 }],
    vehicleCategory: 'car',
    routeOverride: route(km, min),
    ...extra,
  });
  assert.ok(r.ok);
  return r.quote;
};

test('taxi : 650 F au départ + 140 F/km, avec un maximum', () => {
  const prices = [quote(2.4, 7), quote(9.5, 17), quote(20.4, 33)].map((q) => [q.customerTotal, q.maximumTotal]);
  assert.deepEqual(prices, [[1000, 1500], [2000, 2500], [3500, 4500]]);
  assert.equal(computeTaxiMaximum(2100), 3100);
});

test('taxi : pas de hausse en heure de pointe, en priorité ou si le trajet dure', () => {
  assert.equal(quote(9.5, 90, { isPeakHour: true, isPriority: true }).customerTotal, 2000);
});

test('taxi : le chauffeur garde tout', () => {
  const q = quote(9.5, 17);
  assert.equal(q.platformCommission, 0);
  assert.equal(q.courierEarnings, q.customerTotal);
});
