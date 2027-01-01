const RECENT_KEY = 'rovia-recent-places';

export interface RecentPlace {
  address: string;
  detail?: string;
  lat: number;
  lng: number;
}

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

export function loadRecentPlaces(): RecentPlace[] {
  const list = read<RecentPlace[]>(RECENT_KEY, []);
  return Array.isArray(list) ? list.filter((p) => p?.address && Number.isFinite(p.lat) && Number.isFinite(p.lng)) : [];
}

export function rememberPlace(place: RecentPlace): RecentPlace[] {
  const next = [place, ...loadRecentPlaces().filter((p) => p.address !== place.address)].slice(0, 5);
  write(RECENT_KEY, next);
  return next;
}
