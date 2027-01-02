import type { SupabaseClient } from '@supabase/supabase-js';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { streetName } from '../../src/lib/placeNames.ts';
import { DEFAULT_CITIES } from './geospatialEngine.ts';

/**
 * Rues nommées, lieux publics et quartiers d'OpenStreetMap autour d'un point.
 * La ville est copiée par cases dans notre base : une case se lit une fois chez
 * OpenStreetMap, puis répond tout de suite, pour tout le monde.
 */
interface Spot { name: string; lat: number; lng: number }
export interface Around { streets: Spot[]; places: Array<Spot & { type: string }>; area: string | null }
const RADIUS_M = 300;
const AREA_M = 1200;
/** Découpage standard des cartes : à 14, une case fait environ 2,4 km. */
const ZOOM = 14;
const SOURCE = 'https://tiles.openfreemap.org/planet';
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

export function osmType(group: string, kind: string): string | null {
  if (group === 'place_of_worship') return /muslim|mosque/.test(kind) ? 'mosque' : 'church';
  if (AMENITY[kind]) return AMENITY[kind];
  if (kind === 'supermarket') return 'supermarket';
  if (kind === 'mall') return 'shopping_mall';
  if (kind === 'bakery') return 'bakery';
  if (/^(hotel|guest_house|motel)$/.test(kind) || group === 'lodging') return 'hotel';
  if (/^(stadium|sports_centre)$/.test(kind)) return 'stadium';
  if (kind === 'park') return 'park';
  if (/^(shop|grocery|clothing_store)$/.test(group)) return 'store';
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

const latin = (props: Record<string, unknown>) => String(props['name:fr'] || props['name:latin'] || props.name || '').trim();

/** Ne garde que l'utile : les codes comme « Rue L127 » n'entrent pas dans la base. */
export function readTile(buffer: Uint8Array, x: number, y: number): Tile {
  const { layers } = new VectorTile(new PbfReader(buffer));
  const tile: Tile = { streets: [], places: [], areas: [] };
  const each = (layer: string, read: (props: Record<string, unknown>, geometry: GeoJSON.Geometry) => void) => {
    for (let i = 0; i < (layers[layer]?.length ?? 0); i += 1) {
      const { properties, geometry } = layers[layer].feature(i).toGeoJSON(x, y, ZOOM);
      read(properties || {}, geometry);
    }
  };
  each('transportation_name', (props, geometry) => {
    const name = streetName(latin(props));
    if (!name) return;
    const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.type === 'MultiLineString' ? geometry.coordinates : [];
    for (const line of lines) tile.streets.push([name, line.map(([lng, lat]) => [round(lat), round(lng)])]);
  });
  each('poi', (props, geometry) => {
    const name = latin(props);
    const type = osmType(String(props.class || ''), String(props.subclass || ''));
    if (name && type && geometry.type === 'Point') tile.places.push([name, type, round(geometry.coordinates[1]), round(geometry.coordinates[0])]);
  });
  each('place', (props, geometry) => {
    const name = latin(props);
    if (name && /^(neighbourhood|quarter|suburb)$/.test(String(props.class)) && geometry.type === 'Point') tile.areas.push([name, round(geometry.coordinates[1]), round(geometry.coordinates[0])]);
  });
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
      // Les cases se chevauchent un peu : le même lieu peut revenir deux fois.
      if (metres <= RADIUS_M && !places.some((p) => p.name === name && p.lat === y && p.lng === x)) places.push({ name, type, lat: y, lng: x, metres });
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

/** L'adresse des cartes change à chaque mise à jour : la source donne celle du moment. */
let template: Promise<string> | null = null;
const tileUrl = () =>
  (template ||= fetch(SOURCE, { signal: AbortSignal.timeout(8000) })
    .then(async (res) => ((await res.json()) as { tiles: string[] }).tiles[0])
    .catch((err) => {
      template = null;
      throw err;
    }));

async function askOpenStreetMap(x: number, y: number): Promise<Tile | null> {
  try {
    const url = (await tileUrl()).replace('{z}', String(ZOOM)).replace('{x}', String(x)).replace('{y}', String(y));
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return readTile(new Uint8Array(await res.arrayBuffer()), x, y);
  } catch (err) {
    console.warn('OpenStreetMap:', err instanceof Error ? err.message : err);
    return null;
  }
}

function loadTile(admin: SupabaseClient | null, x: number, y: number): Promise<Tile | null> {
  const key = `${ZOOM}/${x}/${y}`;
  const ready = memory.get(key);
  if (ready) return Promise.resolve(ready);
  const running = loading.get(key);
  if (running) return running;
  const task = (async () => {
    const saved = admin ? (await admin.from('osm_tiles').select('data').eq('key', key).maybeSingle()).data : null;
    let tile = (saved?.data as Tile | undefined) ?? null;
    if (!tile) {
      tile = await askOpenStreetMap(x, y);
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

const column = (lng: number) => Math.floor(((lng + 180) / 360) * 2 ** ZOOM);
const line = (lat: number) => {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** ZOOM);
};

export async function readAround(admin: SupabaseClient | null, lat: number, lng: number): Promise<Around | null> {
  const reach = AREA_M / 111_000;
  const wanted = new Map<string, [number, number]>();
  for (const y of [lat - reach, lat, lat + reach]) for (const x of [lng - reach, lng, lng + reach]) wanted.set(`${column(x)}/${line(y)}`, [column(x), line(y)]);
  const late = new Promise<null>((done) => setTimeout(() => done(null), WAIT_MS));
  const tiles = await Promise.all([...wanted.values()].map(([x, y]) => Promise.race([loadTile(admin, x, y), late])));
  const found = tiles.filter((tile): tile is Tile => Boolean(tile));
  return found.length > 0 ? lookAround(lat, lng, found) : null;
}
