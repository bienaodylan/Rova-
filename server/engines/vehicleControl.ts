/** Règles de contrôle des voitures. */
export const CAR_PHOTOS = ['front', 'back', 'inside', 'trunk'] as const;
export const DRIVER_PAPERS = ['license', 'registration', 'insurance', 'inspection'] as const;
export const MONTHLY_DAYS = 30;
export const COMPLAINT_WINDOW = 20;
export const COMPLAINT_LIMIT = 3;

export type CheckKind = 'signup' | 'refresh';
export type PhotoKey = (typeof CAR_PHOTOS)[number] | (typeof DRIVER_PAPERS)[number];

/** Dossier complet à l'inscription ; ensuite, seulement les photos de la voiture. */
export const requiredPhotos = (kind: CheckKind): PhotoKey[] =>
  kind === 'signup' ? [...CAR_PHOTOS, ...DRIVER_PAPERS] : [...CAR_PHOTOS];

/**
 * Trois « Non » sur les vingt dernières réponses suspendent le chauffeur.
 * Les réponses d'avant la dernière validation ne comptent plus : il repart à zéro.
 */
export function tooManyComplaints(answers: Array<{ clean: boolean; at: number }>, lastApprovedAt = 0): boolean {
  return (
    answers
      .filter((a) => a.at > lastApprovedAt)
      .sort((a, b) => b.at - a.at)
      .slice(0, COMPLAINT_WINDOW)
      .filter((a) => !a.clean).length >= COMPLAINT_LIMIT
  );
}

export const nextPhotosDue = (approvedAt: number) => new Date(approvedAt + MONTHLY_DAYS * 86_400_000).toISOString();
