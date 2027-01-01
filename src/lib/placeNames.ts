import { distanceKm, Point } from './suggestions.ts';

/** Ce que l'on cite pour se situer à Abidjan, plutôt qu'un numéro de rue. */
const LANDMARKS = [
  'pharmacy', 'school', 'university', 'hospital', 'church', 'mosque', 'supermarket', 'market', 'shopping_mall',
  'gas_station', 'bank', 'hotel', 'police', 'bus_station', 'stadium', 'city_hall', 'embassy', 'airport', 'restaurant', 'bakery',
];
const NEAR_M = 35;
const cache = new Map<string, Promise<string>>();

/** « PHARMACIE LES ARUMS » → « Pharmacie les Arums » ; les sigles courts restent en capitales. */
export function tidyName(name: string): string {
  const letters = name.replace(/[^\p{L}]/gu, '');
  if (letters.length < 8 || letters !== letters.toUpperCase()) return name;
  return name
    .toLowerCase()
    .split(' ')
    .map((word, i) => {
      if (i > 0 && /^(de|du|des|la|le|les|et|en|aux?|d'|l')$/.test(word)) return word;
      if (/^(chu|chr|sgbci|sib|bicici|sodeci|cie|cnps|rti|ubs|boa)$/.test(word)) return word.toUpperCase();
      return word.replace(/(^|['’(-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());
    })
    .join(' ');
}

async function fromGoogle(point: Point, lib: google.maps.PlacesLibrary): Promise<string | null> {
  const { places } = await lib.Place.searchNearby({
    fields: ['displayName', 'location'],
    locationRestriction: { center: point, radius: 180 },
    includedPrimaryTypes: LANDMARKS,
    maxResultCount: 5,
    rankPreference: lib.SearchNearbyRankPreference.DISTANCE,
    language: 'fr',
    region: 'ci',
  });
  const first = places.find((p) => p.displayName && p.location);
  if (!first) return null;
  const metres = distanceKm(point, { lat: first.location!.lat(), lng: first.location!.lng() }) * 1000;
  const name = tidyName(first.displayName!);
  return metres <= NEAR_M ? name : `Près de ${name}`;
}

async function fromServer(point: Point): Promise<string> {
  const res = await fetch(`/api/geo/reverse?lat=${point.lat}&lng=${point.lng}`);
  if (!res.ok) throw new Error('reverse');
  const data = await res.json();
  if (data.poi) return `Près de ${tidyName(data.poi)}`;
  return [data.road, data.area].filter(Boolean).join(', ') || data.shortName;
}

/** Nom parlant d'un point de la carte. */
export function namePoint(point: Point, lib: google.maps.PlacesLibrary | null, fallback: string): Promise<string> {
  const key = `${point.lat.toFixed(4)},${point.lng.toFixed(4)}`;
  const known = cache.get(key);
  if (known) return known;
  const name = (async () => {
    if (lib) {
      try {
        const found = await fromGoogle(point, lib);
        if (found) return found;
      } catch (err) {
        console.warn('Google Places:', err instanceof Error ? err.message : err);
      }
    }
    return (await fromServer(point)) || fallback;
  })();
  cache.set(key, name);
  return name.catch(() => {
    cache.delete(key);
    return fallback;
  });
}
