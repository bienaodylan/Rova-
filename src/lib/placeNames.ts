import { distanceKm, Point } from './suggestions.ts';

/** Ce que l'on cite pour se situer à Abidjan, du plus parlant au moins parlant. */
const LANDMARKS: Record<string, number> = {
  pharmacy: 1, hospital: 1, university: 1, airport: 1, stadium: 1, shopping_mall: 1, market: 0.95, supermarket: 0.95,
  church: 0.9, mosque: 0.9, embassy: 0.9, city_hall: 0.9, police: 0.9, gas_station: 0.9, hotel: 0.8, school: 0.8,
  bus_station: 0.8, bank: 0.75, bakery: 0.6, restaurant: 0.4,
};
const cache = new Map<string, PlaceLabel>();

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
    if (!readable(place.name)) return;
    const metres = distanceKm(point, place) * 1000;
    const score = (LANDMARKS[place.type] ?? 0.4) * (1 - rank / 30) * Math.exp(-metres / 130);
    if (score > top) {
      top = score;
      best = { ...place, metres };
    }
  });
  return best;
}

/** Lieux ouverts au public : on peut dire « je suis au… ». Les bureaux et fournisseurs n'aident personne. */
const PUBLIC_PLACE = /restaurant|bar|lounge|club|cafe|coffee|bakery|food|shop|store|market|mall|salon|spa|gym|fitness|stadium|park|cinema|theater|museum|hotel|church|mosque|worship|school|university|college|hospital|clinic|medical|dentist|pharmacy|bank|gas_station|station|police|embassy|city_hall|library|complex|apartment_building|event_venue|beach|marina/;
const EXACT_M = 30;
const STREET_M = 120;

/** « 8e et 9e tranche » : plusieurs zones collées par la carte, aucune adresse ne s'écrit ainsi. */
export const isMergedZone = (name: string) => /\d+\s*(?:e|è|er|ère|ème|eme)\s*(?:et|&|\/|,|-)\s*\d+/i.test(name);

const readable = (name: string) =>
  name.length <= 42 && /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}\p{S}]+$/u.test(name) && /\p{L}{2}/u.test(name) && !name.includes('--') && !isMergedZone(name);

/** Nouveaux noms officiels que peu de gens utilisent encore : on garde le nom que dit tout le monde. */
const USUAL_NAMES: Record<string, string> = {
  'avenue kablan duncan': 'Rue des Jardins',
  'boulevard des martyrs': 'Boulevard Latrille',
  'boulevard felix houphouet boigny': 'Boulevard VGE',
};
const plainText = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/-/g, ' ').toLowerCase();

/** Garde les vraies rues (« Avenue Koné Tiemoko Meyliet »), pas les codes (« Rue L127 », « BP 1320 »). */
export function streetName(raw: string): string | null {
  const name = raw
    .replace(/^\d+(?:\s*-\s*\d+)?\s+/, '')
    .replace(/^(?:Bd|Bld|Boul)\.?\s/i, 'Boulevard ')
    .replace(/^Ave?\.?\s/i, 'Avenue ')
    .trim();
  const parts = name.match(/^(rue|avenue|boulevard|impasse|allée|voie|route|passage|place|autoroute|pont|carrefour|rond-point|corniche)\s+(.+)$/i);
  if (!parts || /\d/.test(parts[2]) || !/\p{L}{3}/u.test(parts[2])) return null;
  return USUAL_NAMES[plainText(name)] ?? name[0].toUpperCase() + name.slice(1);
}

export interface PlaceLabel { title: string; detail: string }
interface Street extends Point { name: string; main?: boolean }

const metresTo = (a: Point, b: Point) => distanceKm(a, b) * 1000;

/**
 * Le lieu public où se trouve le point, s'il y en a un à quelques pas. `known` arrive du plus
 * connu au moins connu : un supermarché célèbre à 25 m vaut mieux qu'une petite enseigne à 5 m.
 */
export function exactPlace(point: Point, around: Landmark[], known: Landmark[] = []): Landmark | null {
  let best: Landmark | null = null;
  let top = 0;
  const consider = (place: Landmark, fame: number, within: number) => {
    const metres = metresTo(point, place);
    if (metres > within || !readable(place.name) || !PUBLIC_PLACE.test(place.type)) return;
    const score = fame * (0.5 + (LANDMARKS[place.type] ?? 0.3) / 2) * Math.exp(-metres / 20);
    if (score > top) {
      top = score;
      best = place;
    }
  };
  known.forEach((place, rank) => consider(place, 1 - rank / 40, EXACT_M * 1.5));
  around.forEach((place) => consider(place, 0.35, EXACT_M));
  return best;
}

/** La rue la plus proche ; une avenue un peu plus loin l'emporte sur une ruelle. */
export function bestStreet(point: Point, list: Street[]): string | null {
  let best: string | null = null;
  let near = STREET_M;
  for (const street of list) {
    const name = streetName(street.name);
    if (!name) continue;
    const metres = metresTo(point, street) * (/^(avenue|boulevard|autoroute)/i.test(name) ? 0.6 : 1) * (street.main ? 0.5 : 1);
    if (metres < near) {
      near = metres;
      best = name;
    }
  }
  return best;
}

/** Un nom principal que le chauffeur reconnaît, et de quoi le situer. */
export function describePoint(found: { place?: string | null; street?: string | null; landmark?: string | null; area?: string | null }, fallback: string): PlaceLabel {
  const area = found.area && !isMergedZone(found.area) ? found.area.replace(/^Le Plateau$/, 'Plateau') : '';
  const near = found.landmark ? `Près de ${tidyName(found.landmark)}` : '';
  const join = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(', ');
  if (found.place) return { title: tidyName(found.place), detail: join(found.street, area) };
  if (found.street) return { title: found.street, detail: join(near, area) };
  if (near) return { title: near, detail: area };
  return area ? { title: area, detail: '' } : { title: fallback, detail: '' };
}

const pause = (ms: number) => new Promise((done) => window.setTimeout(done, ms));

/** Google se charge en même temps que la carte : on l'attend un peu plutôt que de donner un nom vague. */
async function googleReady(): Promise<boolean> {
  for (let i = 0; i < 40; i += 1) {
    if (typeof google !== 'undefined' && typeof google.maps?.importLibrary === 'function') return true;
    await pause(125);
  }
  return false;
}

async function fromGoogle(point: Point, accuracy: number, fallback: string): Promise<{ label: PlaceLabel; complete: boolean } | null> {
  const [lib, geocoding] = await Promise.all([
    google.maps.importLibrary('places') as Promise<google.maps.PlacesLibrary>,
    google.maps.importLibrary('geocoding') as Promise<google.maps.GeocodingLibrary>,
  ]);
  const search = async (options: Partial<google.maps.places.SearchNearbyRequest>, radius: number): Promise<Landmark[]> => {
    const { places } = await lib.Place.searchNearby({
      fields: ['displayName', 'location', 'primaryType'], locationRestriction: { center: point, radius }, maxResultCount: 20, language: 'fr', region: 'ci', ...options,
    });
    return places.flatMap((p) => (p.displayName && p.location ? [{ name: p.displayName, type: p.primaryType || '', lat: p.location.lat(), lng: p.location.lng() }] : []));
  };
  // Position trop vague pour affirmer dans quel lieu se trouve la personne.
  const sure = accuracy <= EXACT_M;
  let complete = true;
  const missed = (err: unknown): Landmark[] => {
    complete = false;
    console.warn('Google Places:', err instanceof Error ? err.message : err);
    return [];
  };
  const [known, address] = await Promise.all([
    search({ rankPreference: lib.SearchNearbyRankPreference.POPULARITY, includedPrimaryTypes: Object.keys(LANDMARKS) }, 250).catch(missed),
    new geocoding.Geocoder().geocode({ location: point, language: 'fr', region: 'ci' }).then((r) => r.results).catch(() => []),
  ]);
  // Les lieux connus suffisent souvent ; les petites enseignes ne sont cherchées que s'il le faut.
  let place = sure ? exactPlace(point, [], known)?.name : null;
  if (sure && !place && complete) place = exactPlace(point, await search({ rankPreference: lib.SearchNearbyRankPreference.DISTANCE }, 60).catch(missed), known)?.name;
  const part = (result: google.maps.GeocoderResult, ...types: string[]) => result.address_components.find((c) => types.some((type) => c.types.includes(type)))?.long_name;
  const streets = address.flatMap((r) => {
    const name = part(r, 'route');
    return name ? [{ name, lat: r.geometry.location.lat(), lng: r.geometry.location.lng(), main: r.types.includes('route') }] : [];
  });
  const pick = (...types: string[]) => address.map((r) => part(r, ...types)).find(Boolean);
  const commune = pick('sublocality_level_1');
  // Au Plateau, la commune parle plus que ses petits quartiers.
  const area = (commune === 'Le Plateau' ? null : pick('neighborhood', 'sublocality_level_2')) || commune || pick('locality');
  let landmark = place ? null : bestLandmark(point, known)?.name;
  // Google n'a pas répondu : la carte libre donne au moins un repère.
  if (!place && !landmark && !complete) landmark = (await serverPlace(point).catch(() => null))?.landmark;
  const street = bestStreet(point, streets);
  return place || street || landmark ? { label: describePoint({ place, street, landmark, area }, fallback), complete } : null;
}

async function serverPlace(point: Point): Promise<{ street: string | null; landmark: string | null; area: string }> {
  const res = await fetch(`/api/geo/reverse?lat=${point.lat}&lng=${point.lng}`);
  if (!res.ok) throw new Error('reverse');
  const data = await res.json();
  return { street: data.road ? streetName(data.road) : null, landmark: data.poi && readable(data.poi) ? data.poi : null, area: data.area };
}

/** Nom d'un point de la carte. `accuracy` : précision du GPS en mètres, 0 quand la personne a placé le repère elle-même. */
export async function namePoint(point: Point, options: { google: boolean; fallback: string; accuracy?: number }): Promise<PlaceLabel> {
  const { fallback, accuracy = 0 } = options;
  const key = `${point.lat.toFixed(4)},${point.lng.toFixed(4)},${accuracy <= EXACT_M}`;
  const known = cache.get(key);
  if (known) return known;
  if (options.google && (await googleReady())) {
    try {
      const found = await fromGoogle(point, accuracy, fallback);
      if (found) {
        // Seuls les noms complets sont gardés : un nom de secours se redemande.
        if (found.complete) cache.set(key, found.label);
        return found.label;
      }
    } catch (err) {
      console.warn('Google Places:', err instanceof Error ? err.message : err);
    }
  }
  return serverPlace(point).then((found) => describePoint(found, fallback)).catch(() => ({ title: fallback, detail: '' }));
}

/** Nom du lieu touché sur la carte Google. */
export async function namePlace(id: string): Promise<string | null> {
  try {
    const { Place } = (await google.maps.importLibrary('places')) as google.maps.PlacesLibrary;
    const { place } = await new Place({ id, requestedLanguage: 'fr' }).fetchFields({ fields: ['displayName'] });
    return place.displayName ? tidyName(place.displayName) : null;
  } catch {
    return null;
  }
}
