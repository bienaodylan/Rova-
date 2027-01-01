import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useRovaApp } from '../context/RovaAppContext';
import { loadVisits } from '../lib/recentPlaces';
import { PopularPlace, Point, rankSuggestions, Visit } from '../lib/suggestions';
import { isSupabaseConfigured, supabaseApiFetch } from '../lib/supabase';

let popularCache: Promise<PopularPlace[]> | null = null;
function loadPopular(): Promise<PopularPlace[]> {
  popularCache ||= fetch('/api/v1/places/popular')
    .then((res) => (res.ok ? res.json() : { places: [] }))
    .then((data) => (Array.isArray(data.places) ? data.places : []))
    .catch(() => []);
  return popularCache;
}

/** Destinations classées pour ce client, à cet endroit et à cette heure. */
export function useSuggestions(from: Point, active = true, limit = 5) {
  const { recipients } = useRovaApp();
  const signedIn = Boolean(useAuth().firebaseUser);
  const [popular, setPopular] = useState<PopularPlace[]>([]);
  const [past, setPast] = useState<Visit[]>([]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void loadPopular().then((list) => !cancelled && setPopular(list));
    if (signedIn && isSupabaseConfigured()) {
      supabaseApiFetch<{ visits: Visit[] }>('/api/v1/places/history')
        .then((data) => !cancelled && setPast(data.visits || []))
        .catch(() => {});
    } else setPast([]);
    return () => {
      cancelled = true;
    };
  }, [active, signedIn]);

  return useMemo(() => {
    if (!active) return [];
    // Une course connue du serveur et du téléphone à la même heure ne compte qu'une fois.
    const local = loadVisits().filter((v) => !past.some((p) => p.address === v.address && Math.abs(p.at - v.at) < 3_600_000));
    return rankSuggestions({ from, visits: [...past, ...local], saved: recipients, popular, limit });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, from.lat, from.lng, past, popular, recipients, limit]);
}
