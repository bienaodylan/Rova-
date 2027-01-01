import berline from '../assets/cars/berline.webp';
import suv from '../assets/cars/suv.webp';
import compacte from '../assets/cars/compacte.webp';

export type CarModel = 'berline' | 'suv' | 'compacte';

/** Une seule formule : trois carrosseries, même prix, même confort. */
export const CARS: Array<{ id: CarModel; fr: string; en: string; src: string }> = [
  { id: 'berline', fr: 'Berline', en: 'Sedan', src: berline },
  { id: 'suv', fr: 'SUV', en: 'SUV', src: suv },
  { id: 'compacte', fr: 'Compacte', en: 'Compact', src: compacte },
];

const CAR_KEY = 'rovia-car';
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

export function loadCar(): CarModel {
  const saved = read<string>(CAR_KEY, 'berline');
  return CARS.find((c) => c.id === saved)?.id ?? 'berline';
}

export const saveCar = (id: CarModel) => write(CAR_KEY, id);

export function loadRecentPlaces(): RecentPlace[] {
  const list = read<RecentPlace[]>(RECENT_KEY, []);
  return Array.isArray(list) ? list.filter((p) => p?.address && Number.isFinite(p.lat) && Number.isFinite(p.lng)) : [];
}

export function rememberPlace(place: RecentPlace): RecentPlace[] {
  const next = [place, ...loadRecentPlaces().filter((p) => p.address !== place.address)].slice(0, 5);
  write(RECENT_KEY, next);
  return next;
}
