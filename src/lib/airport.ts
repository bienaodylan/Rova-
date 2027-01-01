import { ABIDJAN_PLACES } from './suggestions.ts';

const place = ABIDJAN_PLACES.find((p) => p.kind === 'airport')!;
/** Départ tout prêt pour aller chercher quelqu'un à l'aéroport. */
export const AIRPORT = { address: place.name, lat: place.lat, lng: place.lng };
