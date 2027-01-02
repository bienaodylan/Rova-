/** Lecture d'OpenStreetMap autour d'un point : rues nommées, lieux publics et quartier. */
interface Spot { name: string; lat: number; lng: number }
export interface Around { streets: Spot[]; places: Array<Spot & { type: string }>; area: string | null }
interface OsmElement { type: string; lat?: number; lon?: number; center?: { lat: number; lon: number }; geometry?: Array<{ lat: number; lon: number }>; tags?: Record<string, string> }

const RADIUS_M = 300;
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const KEEP_MS = 24 * 3_600_000;
const cache = new Map<string, { at: number; value: Around }>();

const AMENITY: Record<string, string> = {
  pharmacy: 'pharmacy', hospital: 'hospital', clinic: 'hospital', university: 'university', college: 'school', school: 'school', police: 'police',
  fuel: 'gas_station', bank: 'bank', restaurant: 'restaurant', fast_food: 'restaurant', bar: 'bar', pub: 'bar', nightclub: 'bar', cafe: 'cafe',
  marketplace: 'market', townhall: 'city_hall', bus_station: 'bus_station', cinema: 'cinema', theatre: 'theater', embassy: 'embassy',
};

export function osmType(tags: Record<string, string>): string | null {
  if (tags.amenity === 'place_of_worship') return tags.religion === 'muslim' ? 'mosque' : 'church';
  if (tags.amenity && AMENITY[tags.amenity]) return AMENITY[tags.amenity];
  if (tags.shop) return tags.shop === 'supermarket' ? 'supermarket' : tags.shop === 'mall' ? 'shopping_mall' : tags.shop === 'bakery' ? 'bakery' : 'store';
  if (/^(hotel|guest_house|motel)$/.test(tags.tourism || '')) return 'hotel';
  if (/^(stadium|sports_centre|park)$/.test(tags.leisure || '')) return tags.leisure === 'park' ? 'park' : 'stadium';
  if (tags.office === 'diplomatic') return 'embassy';
  return null;
}

/** Point d'une rue le plus proche : la rue passe devant la personne, pas à son milieu. */
export function nearestOnLine(lat: number, lng: number, line: Array<{ lat: number; lon: number }>): { lat: number; lng: number; metres: number } {
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
  const ky = 110_574;
  let best = { lat: line[0].lat, lng: line[0].lon, metres: Infinity };
  for (let i = 0; i < line.length; i += 1) {
    const a = line[i];
    const b = line[i + 1] ?? a;
    const ax = (a.lon - lng) * kx, ay = (a.lat - lat) * ky, dx = (b.lon - a.lon) * kx, dy = (b.lat - a.lat) * ky;
    const size = dx * dx + dy * dy;
    const t = size ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / size)) : 0;
    const metres = Math.hypot(ax + t * dx, ay + t * dy);
    if (metres < best.metres) best = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lon + (b.lon - a.lon) * t, metres };
  }
  return best;
}

export function readElements(lat: number, lng: number, elements: OsmElement[]): Around {
  const streets = new Map<string, Spot & { metres: number }>();
  const places: Around['places'] = [];
  let area: { name: string; metres: number } | null = null;
  for (const el of elements) {
    const tags = el.tags || {};
    const name = tags['name:fr'] || tags.name;
    if (!name) continue;
    const at = el.center ? { lat: el.center.lat, lng: el.center.lon } : el.lat !== undefined && el.lon !== undefined ? { lat: el.lat, lng: el.lon } : null;
    if (tags.highway && el.geometry?.length) {
      const near = nearestOnLine(lat, lng, el.geometry);
      if (near.metres < (streets.get(name)?.metres ?? Infinity)) streets.set(name, { name, ...near });
    } else if (tags.place && at) {
      const { metres } = nearestOnLine(lat, lng, [{ lat: at.lat, lon: at.lng }]);
      if (!area || metres < area.metres) area = { name, metres };
    } else {
      const type = osmType(tags);
      const spot = at ?? (el.geometry?.length ? { lat: el.geometry[0].lat, lng: el.geometry[0].lon } : null);
      if (type && spot) places.push({ name, type, ...spot });
    }
  }
  return {
    streets: [...streets.values()].sort((a, b) => a.metres - b.metres).slice(0, 12).map(({ name, lat: y, lng: x }) => ({ name, lat: y, lng: x })),
    places: places.slice(0, 80),
    area: area?.name ?? null,
  };
}

export async function readAround(lat: number, lng: number): Promise<Around | null> {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const known = cache.get(key);
  if (known && Date.now() - known.at < KEEP_MS) return known.value;
  const here = `(around:${RADIUS_M},${lat.toFixed(5)},${lng.toFixed(5)})`;
  const query = `[out:json][timeout:5];way[highway][name]${here};out tags geom;(nwr[amenity][name]${here};nwr[shop][name]${here};nwr[tourism][name]${here};nwr[leisure][name]${here};nwr[office=diplomatic][name]${here};);out tags center;node[place~"^(neighbourhood|quarter)$"][name](around:1200,${lat.toFixed(5)},${lng.toFixed(5)});out;`;
  for (const server of SERVERS) {
    try {
      const res = await fetch(server, {
        method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(4500),
        headers: { 'User-Agent': 'Rovia/1.0 (https://rovia-taxi.vercel.app)', Accept: 'application/json' },
      });
      if (!res.ok) continue;
      const value = readElements(lat, lng, ((await res.json()) as { elements: OsmElement[] }).elements || []);
      if (cache.size > 2000) cache.clear();
      cache.set(key, { at: Date.now(), value });
      return value;
    } catch {
      // Serveur occupé : on essaie le suivant.
    }
  }
  return null;
}
