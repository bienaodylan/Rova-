import type { SupabaseClient } from '@supabase/supabase-js';
import { streetName } from '../../src/lib/placeNames.ts';
import { DEFAULT_CITIES } from './geospatialEngine.ts';

/**
 * Rues nommées, lieux publics et quartiers d'OpenStreetMap autour d'un point.
 * La ville est copiée par cases dans notre base : une case se lit une fois chez
 * OpenStreetMap, puis répond tout de suite, pour tout le monde.
 */
interface Spot { name: string; lat: number; lng: number }
export interface Around { streets: Spot[]; places: Array<Spot & { type: string }>; area: string | null }
interface OsmElement { type: string; lat?: number; lon?: number; center?: { lat: number; lon: number }; geometry?: Array<{ lat: number; lon: number }>; tags?: Record<string, string> }

const RADIUS_M = 300;
const AREA_M = 1200;
const TILE = 0.04;
const SERVERS = ['https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter'];
const WAIT_MS = 5000;
type Line = Array<[number, number]>;
export interface Tile { streets: Array<[string, Line]>; places: Array<[string, string, number, number]>; areas: Array<[string, number, number]> }
const memory = new Map<string, Tile>();
const loading = new Map<string, Promise<Tile | null>>();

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
export function nearestOnLine(lat: number, lng: number, line: Line): { lat: number; lng: number; metres: number } {
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
  const ky = 110_574;
  let best = { lat: line[0][0], lng: line[0][1], metres: Infinity };
  for (let i = 0; i < line.length; i += 1) {
    const a = line[i];
    const b = line[i + 1] ?? a;
    const ax = (a[1] - lng) * kx, ay = (a[0] - lat) * ky, dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * ky;
    const size = dx * dx + dy * dy;
    const t = size ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / size)) : 0;
    const metres = Math.hypot(ax + t * dx, ay + t * dy);
    if (metres < best.metres) best = { lat: a[0] + (b[0] - a[0]) * t, lng: a[1] + (b[1] - a[1]) * t, metres };
  }
  return best;
}

const round = (n: number) => Math.round(n * 1e5) / 1e5;

/** Ne garde que l'utile : les codes comme « Rue L127 » n'entrent pas dans la base. */
export function readTile(elements: OsmElement[]): Tile {
  const tile: Tile = { streets: [], places: [], areas: [] };
  for (const el of elements) {
    const tags = el.tags || {};
    const name = tags['name:fr'] || tags.name;
    if (!name) continue;
    const at = el.center ?? (el.lat !== undefined && el.lon !== undefined ? { lat: el.lat, lon: el.lon } : null);
    if (tags.highway) {
      const clean = streetName(name);
      if (clean && el.geometry?.length) tile.streets.push([clean, el.geometry.map((p) => [round(p.lat), round(p.lon)])]);
    } else if (/^(neighbourhood|quarter|suburb)$/.test(tags.place || '') && at) tile.areas.push([name, round(at.lat), round(at.lon)]);
    else {
      const type = osmType(tags);
      if (type && at) tile.places.push([name, type, round(at.lat), round(at.lon)]);
    }
  }
  return tile;
}

/** Ce que disent les cases autour d'un point. */
export function lookAround(lat: number, lng: number, tiles: Tile[]): Around {
  const streets = new Map<string, Spot & { metres: number }>();
  const places: Array<Spot & { type: string; metres: number }> = [];
  let area: { name: string; metres: number } | null = null;
  for (const tile of tiles) {
    for (const [name, line] of tile.streets) {
      const near = nearestOnLine(lat, lng, line);
      if (near.metres <= RADIUS_M && near.metres < (streets.get(name)?.metres ?? Infinity)) streets.set(name, { name, ...near });
    }
    for (const [name, type, y, x] of tile.places) {
      const { metres } = nearestOnLine(lat, lng, [[y, x]]);
      if (metres <= RADIUS_M) places.push({ name, type, lat: y, lng: x, metres });
    }
    for (const [name, y, x] of tile.areas) {
      const { metres } = nearestOnLine(lat, lng, [[y, x]]);
      if (metres <= AREA_M && metres < (area?.metres ?? Infinity)) area = { name, metres };
    }
  }
  const closest = <T extends { metres: number }>(list: T[], max: number) => list.sort((a, b) => a.metres - b.metres).slice(0, max);
  return {
    streets: closest([...streets.values()], 12).map(({ metres: _, ...spot }) => spot),
    places: closest(places, 60).map(({ metres: _, ...spot }) => spot),
    area: area?.name ?? null,
  };
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function ask(body: string): Promise<OsmElement[] | null> {
  const query = `[out:json][timeout:25];${body}`;
  for (let turn = 0; turn < 3; turn += 1) {
    for (const server of SERVERS) {
      const { host } = new URL(server);
      try {
        const res = await fetch(server, {
          method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(28_000),
          headers: { 'User-Agent': 'Rovia/1.0 (+https://rovia-taxi.vercel.app)', Accept: '*/*' },
        });
        const text = await res.text();
        if (!res.ok) {
          console.warn('OpenStreetMap', host, res.status, text.replace(/<[^>]+>|\s+/g, ' ').slice(-220));
          continue;
        }
        const data = JSON.parse(text) as { elements?: OsmElement[]; remark?: string };
        // Serveur débordé : il répond « tout va bien » avec une liste vide et une remarque.
        if (data.elements && !data.remark) return data.elements;
        console.warn('OpenStreetMap', host, data.remark);
      } catch (err) {
        console.warn('OpenStreetMap', host, err instanceof Error ? err.message : err);
      }
    }
    await pause(2000 * (turn + 1));
  }
  return null;
}

/** Trois petites demandes passent là où une grosse est refusée. */
async function askOpenStreetMap(row: number, col: number): Promise<Tile | null> {
  const box = `(${(row * TILE).toFixed(4)},${(col * TILE).toFixed(4)},${((row + 1) * TILE).toFixed(4)},${((col + 1) * TILE).toFixed(4)})`;
  const all: OsmElement[] = [];
  for (const body of [
    `way[highway][name]${box};out tags geom;`,
    `(nwr[amenity][name]${box};nwr[shop][name]${box};);out tags center;`,
    `(nwr[tourism][name]${box};nwr[leisure][name]${box};nwr[office=diplomatic][name]${box};node[place][name]${box};);out tags center;`,
  ]) {
    const part = await ask(body);
    if (!part) return null;
    all.push(...part);
  }
  return readTile(all);
}

function loadTile(admin: SupabaseClient | null, row: number, col: number): Promise<Tile | null> {
  const key = `${row}:${col}`;
  const ready = memory.get(key);
  if (ready) return Promise.resolve(ready);
  const running = loading.get(key);
  if (running) return running;
  const task = (async () => {
    const saved = admin ? (await admin.from('osm_tiles').select('data').eq('key', key).maybeSingle()).data : null;
    let tile = (saved?.data as Tile | undefined) ?? null;
    if (!tile) {
      tile = await askOpenStreetMap(row, col);
      if (tile && admin) {
        const { error } = await admin.from('osm_tiles').upsert({ key, data: tile, fetched_at: new Date().toISOString() });
        if (error) console.error('osm_tiles:', error.message);
      }
    }
    if (tile) memory.set(key, tile);
    return tile;
  })().finally(() => loading.delete(key));
  loading.set(key, task);
  return task;
}

export const isServed = (lat: number, lng: number) =>
  DEFAULT_CITIES.some(({ bounds: b }) => lat >= b.minLat && lat <= b.maxLat && lng >= b.minLng && lng <= b.maxLng);

/** `patient` : attend la fin de la copie d'une case nouvelle, au lieu de répondre sans elle. */
export async function readAround(admin: SupabaseClient | null, lat: number, lng: number, patient = false): Promise<Around | null> {
  const reach = AREA_M / 111_000;
  const index = (n: number) => Math.floor(n / TILE);
  const wanted = new Map<string, [number, number]>();
  for (const y of [lat - reach, lat, lat + reach]) for (const x of [lng - reach, lng, lng + reach]) wanted.set(`${index(y)}:${index(x)}`, [index(y), index(x)]);
  const late = new Promise<null>((done) => setTimeout(() => done(null), WAIT_MS));
  const tiles = await Promise.all([...wanted.values()].map(([row, col]) => {
    const own = row === index(lat) && col === index(lng);
    // En copie, une seule case à la fois ; sinon, tout ce qui arrive à temps.
    if (patient) return own ? loadTile(admin, row, col) : null;
    return Promise.race([loadTile(admin, row, col), late]);
  }));
  const found = tiles.filter((tile): tile is Tile => Boolean(tile));
  return memory.has(`${index(lat)}:${index(lng)}`) || found.length > 0 ? lookAround(lat, lng, found) : null;
}
