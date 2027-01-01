import type { VehicleCategory } from '../types/rova';

/** Réduit une photo avant l'envoi : environ 300 Ko au lieu de plusieurs Mo. */
export async function shrinkPhoto(file: File, side = 1600): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const ratio = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * ratio);
    canvas.height = Math.round(img.naturalHeight * ratio);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82));
    if (!blob) throw new Error('photo');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export type PhotoKey = 'front' | 'back' | 'inside' | 'trunk' | 'license' | 'registration' | 'insurance' | 'inspection';
export const CAR_PHOTOS: PhotoKey[] = ['front', 'back', 'inside', 'trunk'];
export const DRIVER_PAPERS: PhotoKey[] = ['license', 'registration', 'insurance', 'inspection'];
const PHOTO_LABEL: Record<PhotoKey, [string, string]> = {
  front: ['Avant', 'Front'],
  back: ['Arrière', 'Back'],
  inside: ['Intérieur', 'Inside'],
  trunk: ['Coffre', 'Boot'],
  license: ['Permis', 'Licence'],
  registration: ['Carte grise', 'Registration'],
  insurance: ['Assurance', 'Insurance'],
  inspection: ['Visite technique', 'Inspection'],
};

/** Mêmes huit photos pour tous ; certaines montrent autre chose selon le véhicule. */
const OTHER_LABELS: Partial<Record<VehicleCategory, Partial<Record<PhotoKey, [string, string]>>>> = {
  motorcycle: { inside: ['Côté', 'Side'], trunk: ['Caisse ou sac', 'Box or bag'], inspection: ['Votre casque', 'Your helmet'] },
  cargo_van: { inside: ['Cabine', 'Cab'], trunk: ['Chargement', 'Load area'] },
  truck: { inside: ['Cabine', 'Cab'], trunk: ['Chargement', 'Load area'] },
};
export const photoLabel = (key: PhotoKey, category: VehicleCategory = 'car') => OTHER_LABELS[category]?.[key] ?? PHOTO_LABEL[key];
