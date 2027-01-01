import type { Point, Visit } from './suggestions';

const VISITS_KEY = 'rovia-visits';
const PICKUP_KEY = 'rovia-last-pickup';
const OLD_KEY = 'rovia-recent-places';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Navigation privée : l'application marche sans mémoire locale.
  }
}

const valid = (p: Point | null | undefined): p is Point => Boolean(p && Number.isFinite(p.lat) && Number.isFinite(p.lng));

/** Destinations choisies sur ce téléphone, pour les suggestions. */
export function loadVisits(): Visit[] {
  const list = read<Visit[]>(VISITS_KEY, []);
  if (Array.isArray(list) && list.length > 0) return list.filter((v) => valid(v) && Boolean(v.address) && Number.isFinite(v.at));
  const old = read<Array<Omit<Visit, 'at'>>>(OLD_KEY, []);
  return Array.isArray(old) ? old.filter((v) => valid(v) && Boolean(v.address)).map((v) => ({ ...v, at: Date.now() - 86_400_000 })) : [];
}

export function rememberVisit(visit: Omit<Visit, 'at'>) {
  // Le même lieu choisi deux fois de suite en une heure ne compte qu'une fois.
  const now = Date.now();
  const rest = loadVisits().filter((v) => !(v.address === visit.address && now - v.at < 3_600_000));
  write(VISITS_KEY, [{ ...visit, at: now }, ...rest].slice(0, 80));
}

export const loadLastPickup = (): Point | null => {
  const point = read<Point | null>(PICKUP_KEY, null);
  return valid(point) ? point : null;
};
export const saveLastPickup = ({ lat, lng }: Point) => write(PICKUP_KEY, { lat, lng });
