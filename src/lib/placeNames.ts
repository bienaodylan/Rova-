import { distanceKm, Point } from './suggestions.ts';

/** Ce que l'on cite pour se situer à Abidjan, du plus parlant au moins parlant. */
const LANDMARKS: Record<string, number> = {
  pharmacy: 1, hospital: 1, university: 1, airport: 1, stadium: 1, shopping_mall: 1, market: 0.95, supermarket: 0.95,
  church: 0.9, mosque: 0.9, embassy: 0.9, city_hall: 0.9, police: 0.9, gas_station: 0.9, hotel: 0.8, school: 0.8,
  bus_station: 0.8, bank: 0.75, bakery: 0.6, restaurant: 0.4,
};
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

export interface Landmark extends Point { name: string; type: string }

/**
 * Le meilleur repère autour d'un point. `list` arrive du plus connu au moins connu :
 * un lieu célèbre à 100 m aide plus un chauffeur qu'une petite enseigne à 20 m.
 */
export function bestLandmark(point: Point, list: Landmark[]): (Landmark & { metres: number }) | null {
  let best: (Landmark & { metres: number }) | null = null;
  let top = 0;
  list.forEach((place, rank) => {
    // Un nom que le chauffeur ne peut pas lire ne sert à rien.
    if (!/^[\p{Script=Latin}\p{N}\p{P}\p{Zs}\p{S}]+$/u.test(place.name) || !/\p{L}/u.test(place.name)) return;
    const metres = distanceKm(point, place) * 1000;
    const score = (LANDMARKS[place.type] ?? 0.4) * (1 - rank / 30) * Math.exp(-metres / 130);
    if (score > top) {
      top = score;
      best = { ...place, metres };
    }
  });
  return best;
}

async function fromGoogle(point: Point, lib: google.maps.PlacesLibrary): Promise<string | null> {
  const { places } = await lib.Place.searchNearby({
    fields: ['displayName', 'location', 'primaryType'],
    locationRestriction: { center: point, radius: 220 },
    includedPrimaryTypes: Object.keys(LANDMARKS),
    maxResultCount: 20,
    rankPreference: lib.SearchNearbyRankPreference.POPULARITY,
    language: 'fr',
    region: 'ci',
  });
  const best = bestLandmark(
    point,
    places.flatMap((p) => (p.displayName && p.location ? [{ name: p.displayName, type: p.primaryType || '', lat: p.location.lat(), lng: p.location.lng() }] : []))
  );
  if (!best) return null;
  const name = tidyName(best.name);
  return best.metres <= NEAR_M ? name : `Près de ${name}`;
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
