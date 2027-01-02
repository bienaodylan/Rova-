export interface Fix { lat: number; lng: number; accuracy: number; at: number }
export type LocationState = 'granted' | 'prompt' | 'denied' | 'unknown';

const GOOD_ENOUGH_M = 20;
const SETTLE_MS = 6000;
const GIVE_UP_MS = 12000;
let lastFix: Fix | null = null;

/** Dernière position connue, si elle est encore fraîche. */
export const recentFix = (maxAgeMs = 120_000): Fix | null => (lastFix && Date.now() - lastFix.at < maxAgeMs ? lastFix : null);

export async function locationState(): Promise<LocationState> {
  try {
    return (await navigator.permissions.query({ name: 'geolocation' })).state;
  } catch {
    return 'unknown';
  }
}

/**
 * Position en deux temps : une première réponse tout de suite (antennes, Wi-Fi),
 * puis le GPS l'affine pendant quelques secondes. `onDone` donne la meilleure.
 */
export function trackPosition(handlers: {
  onFix: (fix: Fix) => void;
  onDone: (fix: Fix) => void;
  onError: (reason: 'denied' | 'unavailable') => void;
}): () => void {
  if (!navigator.geolocation) {
    handlers.onError('unavailable');
    return () => {};
  }
  let best: Fix | null = null;
  let over = false;
  let settle = 0;
  let giveUp = 0;
  let watch = 0;

  const stop = () => {
    over = true;
    navigator.geolocation.clearWatch(watch);
    window.clearTimeout(settle);
    window.clearTimeout(giveUp);
  };
  const finish = () => {
    if (over || !best) return;
    stop();
    handlers.onDone(best);
  };
  const receive = ({ coords, timestamp }: GeolocationPosition) => {
    if (over) return;
    const fix = { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, at: Math.min(timestamp, Date.now()) };
    if (best && fix.accuracy >= best.accuracy) return;
    const first = !best;
    best = fix;
    lastFix = { ...fix, at: Date.now() };
    handlers.onFix(fix);
    if (fix.accuracy <= GOOD_ENOUGH_M) finish();
    else if (first) settle = window.setTimeout(finish, SETTLE_MS);
  };
  const refuse = (err: GeolocationPositionError) => {
    if (over || best) return;
    if (err.code === err.PERMISSION_DENIED) {
      stop();
      handlers.onError('denied');
    }
  };

  watch = navigator.geolocation.watchPosition(receive, refuse, { enableHighAccuracy: true, maximumAge: 15_000, timeout: GIVE_UP_MS });
  navigator.geolocation.getCurrentPosition(receive, refuse, { enableHighAccuracy: false, maximumAge: 180_000, timeout: 6_000 });

  // Le délai ne démarre qu'une fois l'autorisation donnée : lire la question prend du temps.
  const arm = () => {
    if (over || giveUp) return;
    giveUp = window.setTimeout(() => {
      if (over || best) return;
      stop();
      handlers.onError('unavailable');
    }, GIVE_UP_MS);
  };
  void locationState().then((state) => {
    if (state !== 'prompt') return arm();
    const poll = window.setInterval(() => {
      if (over) return window.clearInterval(poll);
      void locationState().then((now) => {
        if (now === 'prompt') return;
        window.clearInterval(poll);
        arm();
      });
    }, 700);
  });
  return stop;
}

/** Suit la personne tant que la carte est ouverte, pour le point bleu. Ne demande jamais l'autorisation lui-même. */
export function followPosition(onMove: (fix: Fix) => void): () => void {
  if (!navigator.geolocation) return () => {};
  const watch = navigator.geolocation.watchPosition(
    ({ coords }) => {
      lastFix = { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, at: Date.now() };
      onMove(lastFix);
    },
    () => {},
    { enableHighAccuracy: true, maximumAge: 5_000 }
  );
  return () => navigator.geolocation.clearWatch(watch);
}

/** Zoom adapté à la précision : quelques rues autour quand le GPS est sûr, plus large quand il hésite. */
export function zoomFor({ lat, accuracy }: Pick<Fix, 'lat' | 'accuracy'>): number {
  const metresPerPixel = Math.max(accuracy, 15) / 90;
  const zoom = Math.log2((156543 * Math.cos((lat * Math.PI) / 180)) / metresPerPixel);
  return Math.round(Math.min(16.5, Math.max(14.5, zoom)) * 2) / 2;
}
