import assert from 'node:assert/strict';
import test from 'node:test';
import { generateAuthoritativeQuote } from '../engines/pricingEngine.ts';

const A = { lat: 5.395, lng: -3.985 };
const B = { lat: 5.36, lng: -3.99 };
const quote = (vehicleCategory: string, distanceKm: number, stops = 1, timingType = 'instant') => {
  const r = generateAuthoritativeQuote({
    pickup: A, stops: Array.from({ length: stops }, () => B), vehicleCategory, timingType,
    routeOverride: { distanceKm, straightLineKm: distanceKm, durationMin: 20, distanceSource: 'google_routes', isFallbackEstimate: false } as never,
  });
  assert.ok(r.ok, r.ok ? '' : r.messageFr);
  return r.quote;
};

test('Livraison : prix fixe par véhicule, sans commission', () => {
  assert.deepEqual(['motorcycle', 'cargo_van', 'truck'].map((v) => quote(v, 10).customerTotal), [1500, 7000, 18000]);
  assert.equal(quote('motorcycle', 2).customerTotal, 1000);
  const q = quote('motorcycle', 10);
  assert.equal(q.courierEarnings, q.customerTotal);
  assert.equal(q.maximumTotal, undefined);
});

test('Livraison : 300 F par adresse en plus à moto, rien pour planifier', () => {
  assert.equal(quote('motorcycle', 10, 5).customerTotal, 2700);
  assert.equal(quote('motorcycle', 10, 1, 'scheduled').customerTotal, 1500);
});
