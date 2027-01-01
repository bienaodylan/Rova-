/**
 * Classement des destinations proposées au client.
 *
 * 1. Ses habitudes : chaque course passée compte, davantage si elle est récente
 *    et si elle a eu lieu à la même heure et le même type de jour.
 * 2. Ses lieux enregistrés : maison le soir, bureau le matin.
 * 3. Les lieux connus d'Abidjan, selon l'heure, le jour et la distance, renforcés
 *    par les destinations les plus demandées sur Rovia.
 *
 * Abidjan vit à l'heure UTC toute l'année : les heures se lisent donc en UTC.
 */
export type PlaceKind = 'airport' | 'mall' | 'market' | 'hospital' | 'school' | 'office' | 'station' | 'hotel' | 'leisure' | 'area' | 'place';

export interface Point { lat: number; lng: number }
export interface KnownPlace extends Point { name: string; area: string; kind: PlaceKind; weight: number }
export interface Visit extends Point { address: string; detail?: string; at: number }
export interface SavedPlace extends Point { name: string; address: string }
export interface PopularPlace extends Point { address: string; riders: number }

export type Reason = 'habit' | 'recent' | 'saved' | 'popular';
export interface Suggestion extends Point {
  id: string;
  title: string;
  detail: string;
  address: string;
  kind: PlaceKind;
  reason: Reason;
  score: number;
}

/** Positions : OpenStreetMap. Le poids est un départ raisonnable, les vraies courses le corrigent. */
export const ABIDJAN_PLACES: KnownPlace[] = [
  { name: 'Aéroport Félix Houphouët-Boigny', area: 'Port-Bouët', kind: 'airport', lat: 5.2542455, lng: -3.9324992, weight: 1 },
  { name: 'Cap Sud', area: 'Marcory', kind: 'mall', lat: 5.2987728, lng: -3.9861152, weight: 0.85 },
  { name: 'PlaYce Marcory', area: 'Marcory', kind: 'mall', lat: 5.3023459, lng: -3.992178, weight: 0.9 },
  { name: 'PlaYce Palmeraie', area: 'Cocody', kind: 'mall', lat: 5.3735336, lng: -3.9335941, weight: 0.8 },
  { name: 'Abidjan Mall', area: 'Cocody', kind: 'mall', lat: 5.3617048, lng: -3.9667766, weight: 0.8 },
  { name: 'Cosmos Yopougon', area: 'Yopougon', kind: 'mall', lat: 5.349236, lng: -4.0746935, weight: 0.85 },
  { name: 'Prima Center', area: 'Marcory', kind: 'mall', lat: 5.2952646, lng: -3.983417, weight: 0.6 },
  { name: 'Marché de Treichville', area: 'Treichville', kind: 'market', lat: 5.3096086, lng: -4.0132231, weight: 0.75 },
  { name: 'Marché de la Palmeraie', area: 'Cocody', kind: 'market', lat: 5.3697547, lng: -3.9597475, weight: 0.5 },
  { name: 'CHU de Cocody', area: 'Cocody', kind: 'hospital', lat: 5.3464711, lng: -3.9946666, weight: 0.6 },
  { name: 'CHU de Treichville', area: 'Treichville', kind: 'hospital', lat: 5.2951376, lng: -4.0028821, weight: 0.6 },
  { name: 'Université Félix Houphouët-Boigny', area: 'Cocody', kind: 'school', lat: 5.3427422, lng: -3.9871308, weight: 0.75 },
  { name: 'Cité Administrative', area: 'Plateau', kind: 'office', lat: 5.3314706, lng: -4.0239364, weight: 0.9 },
  { name: 'Ambassade des États-Unis', area: 'Riviera', kind: 'office', lat: 5.3349621, lng: -3.9760266, weight: 0.45 },
  { name: 'Gare de Bassam', area: 'Treichville', kind: 'station', lat: 5.2996749, lng: -4.0024573, weight: 0.7 },
  { name: 'Sofitel Hôtel Ivoire', area: 'Cocody', kind: 'hotel', lat: 5.3264778, lng: -4.0043241, weight: 0.7 },
  { name: 'Cathédrale Saint-Paul', area: 'Plateau', kind: 'leisure', lat: 5.3320372, lng: -4.020249, weight: 0.45 },
  { name: 'Stade Félix Houphouët-Boigny', area: 'Plateau', kind: 'leisure', lat: 5.3283047, lng: -4.0185225, weight: 0.5 },
  { name: 'Palais de la Culture', area: 'Treichville', kind: 'leisure', lat: 5.312254, lng: -4.0125803, weight: 0.6 },
  { name: 'Parc des Expositions', area: 'Port-Bouët', kind: 'leisure', lat: 5.2648813, lng: -3.9458024, weight: 0.5 },
  { name: 'Parc national du Banco', area: 'Attécoubé', kind: 'leisure', lat: 5.360239, lng: -4.0464481, weight: 0.4 },
  { name: 'Rue des Jardins', area: 'Deux Plateaux', kind: 'area', lat: 5.3593667, lng: -3.9897205, weight: 0.8 },
  { name: 'Zone 4', area: 'Marcory', kind: 'area', lat: 5.2919417, lng: -3.9812673, weight: 0.85 },
  { name: 'Carrefour Château', area: 'Angré', kind: 'area', lat: 5.4123045, lng: -3.9817876, weight: 0.7 },
];

const DAY = 86_400_000;
const isWeekend = (d: Date) => d.getUTCDay() === 0 || d.getUTCDay() === 6;
const hourOf = (d: Date) => d.getUTCHours() + d.getUTCMinutes() / 60;

/** 1 à la même heure, environ 0,1 à cinq heures d'écart ; minuit est collé à 23 h. */
function hourMatch(a: number, b: number): number {
  const gap = Math.abs(a - b);
  const around = Math.min(gap, 24 - gap);
  return Math.exp(-(around * around) / (2 * 2.5 * 2.5));
}

export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6371;
}

/** Ce que les gens cherchent selon l'heure et le jour, de 0,1 à 1. */
function momentFit(kind: PlaceKind, hour: number, weekend: boolean): number {
  const between = (from: number, to: number) => hour >= from && hour < to;
  switch (kind) {
    case 'office': return weekend ? 0.15 : between(6, 15) ? 1 : 0.2;
    case 'school': return weekend ? 0.25 : between(6, 17) ? 0.95 : 0.15;
    case 'market': return between(6, 16) ? 0.9 : 0.15;
    case 'mall': return between(10, 21) ? (weekend || hour >= 16 ? 1 : 0.7) : 0.15;
    case 'leisure': return weekend ? (between(8, 23) ? 0.9 : 0.3) : between(17, 23) ? 0.7 : 0.3;
    case 'area': return hour >= 17 || hour < 2 ? 1 : 0.55;
    case 'hotel': return 0.6;
    case 'hospital': return 0.6;
    case 'station': return between(5, 20) ? 0.8 : 0.3;
    case 'airport': return 0.85;
    default: return 0.5;
  }
}

const HOME = /\b(maison|domicile|chez moi|home)\b/i;
const WORK = /\b(bureau|travail|boulot|office|work)\b/i;
const SAME_PLACE_KM = 0.2;

export function rankSuggestions(input: {
  from: Point;
  now?: number;
  visits?: Visit[];
  saved?: SavedPlace[];
  popular?: PopularPlace[];
  places?: KnownPlace[];
  limit?: number;
}): Suggestion[] {
  const { from, now = Date.now(), visits = [], saved = [], popular = [], places = ABIDJAN_PLACES, limit = 5 } = input;
  const date = new Date(now);
  const hour = hourOf(date);
  const weekend = isWeekend(date);
  const list: Suggestion[] = [];

  const merge = (next: Suggestion) => {
    const same = list.find((s) => distanceKm(s, next) < SAME_PLACE_KM);
    if (!same) list.push(next);
    else {
      same.score += next.score;
      if (same.kind === 'place') same.kind = next.kind;
      same.detail ||= next.detail;
    }
  };

  // 1. Habitudes
  const groups: Visit[][] = [];
  for (const visit of visits) {
    if (!visit.address || !Number.isFinite(visit.lat) || !Number.isFinite(visit.lng) || visit.at > now) continue;
    const group = groups.find((g) => distanceKm(g[0], visit) < SAME_PLACE_KM);
    if (group) group.push(visit);
    else groups.push([visit]);
  }
  for (const group of groups) {
    let strength = 0;
    let sameMoment = 0;
    for (const visit of group) {
      const at = new Date(visit.at);
      const fresh = Math.pow(0.5, (now - visit.at) / DAY / 30);
      const close = hourMatch(hour, hourOf(at)) * (isWeekend(at) === weekend ? 1 : 0.5);
      strength += fresh * (0.35 + 0.65 * close);
      if (close > 0.45) sameMoment += 1;
    }
    const last = group.reduce((a, b) => (b.at > a.at ? b : a));
    merge({
      id: `v:${last.lat},${last.lng}`, title: last.address, detail: last.detail || '', address: last.address,
      lat: last.lat, lng: last.lng, kind: 'place', reason: sameMoment >= 2 ? 'habit' : 'recent',
      score: 4 * (1 - Math.exp(-strength / 1.2)),
    });
  }

  // 2. Lieux enregistrés
  for (const place of saved) {
    let score = 1.2;
    if (HOME.test(place.name) && (hour >= 16 || hour < 3)) score += 1.8;
    if (WORK.test(place.name) && !weekend && hour >= 5 && hour < 11) score += 1.8;
    const known = list.find((s) => distanceKm(s, place) < SAME_PLACE_KM);
    if (known) {
      known.title = place.name;
      known.detail = place.address;
    }
    merge({ id: `s:${place.lat},${place.lng}`, title: place.name, detail: place.address, address: place.address || place.name, lat: place.lat, lng: place.lng, kind: 'place', reason: 'saved', score });
  }

  // 3. Lieux connus, puis destinations les plus demandées
  for (const place of places) {
    const far = distanceKm(from, place);
    // L'aéroport se prend de partout ; le reste attire moins quand il est loin.
    const reach = place.kind === 'airport' ? 1 : Math.exp(-Math.max(0, far - 2) / 9);
    merge({
      id: `p:${place.name}`, title: place.name, detail: place.area, address: place.name, lat: place.lat, lng: place.lng,
      kind: place.kind, reason: 'popular', score: place.weight * momentFit(place.kind, hour, weekend) * reach,
    });
  }
  for (const place of popular) {
    merge({
      id: `r:${place.lat},${place.lng}`, title: place.address, detail: '', address: place.address, lat: place.lat, lng: place.lng,
      kind: 'place', reason: 'popular', score: 0.5 * Math.log10(1 + place.riders) * Math.exp(-Math.max(0, distanceKm(from, place) - 2) / 9),
    });
  }

  // Jamais l'endroit où l'on est déjà, et pas plus de deux lieux connus du même genre.
  const perKind = new Map<PlaceKind, number>();
  return list
    .filter((s) => distanceKm(from, s) >= 0.5)
    .sort((a, b) => b.score - a.score)
    .filter((s) => {
      if (s.reason !== 'popular' || s.kind === 'place') return true;
      const count = (perKind.get(s.kind) || 0) + 1;
      perKind.set(s.kind, count);
      return count <= 2;
    })
    .slice(0, limit);
}

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Lieux déjà connus qui répondent à la recherche, sans attendre le réseau. */
export function matchKnown(text: string, input: { visits?: Visit[]; saved?: SavedPlace[] }, limit = 3): Array<Point & { title: string; detail: string }> {
  const words = plain(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const all = [
    ...(input.saved || []).map((p) => ({ title: p.name, detail: p.address, lat: p.lat, lng: p.lng })),
    ...(input.visits || []).map((v) => ({ title: v.address, detail: v.detail || '', lat: v.lat, lng: v.lng })),
    ...ABIDJAN_PLACES.map((p) => ({ title: p.name, detail: p.area, lat: p.lat, lng: p.lng })),
  ];
  const found: typeof all = [];
  for (const place of all) {
    const hay = plain(`${place.title} ${place.detail}`).split(/[^a-z0-9]+/);
    if (words.every((w) => hay.some((h) => h.startsWith(w))) && !found.some((f) => distanceKm(f, place) < SAME_PLACE_KM)) found.push(place);
    if (found.length === limit) break;
  }
  return found;
}
