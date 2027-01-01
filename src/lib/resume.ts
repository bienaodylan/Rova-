import type { DeliveryDraft } from '../context/RovaAppContext';

/** Ce que la personne faisait avant d'être envoyée chez Google ou Apple. */
type Resume = { ride: DeliveryDraft } | { workspace: 'driver' };
const KEY = 'rovia-resume';

export function saveResume(value: Resume) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Sans mémoire, la personne recommence simplement depuis l'accueil.
  }
}

export function readResume(): Resume | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || 'null') as Resume | null;
  } catch {
    return null;
  }
}

export function clearResume() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Rien à effacer.
  }
}
