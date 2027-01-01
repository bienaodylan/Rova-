import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { isSupabaseConfigured, supabaseApiFetch } from '../lib/supabase';

interface RideToRate { id: string; driverName: string | null; destination: string | null }

/** Après une course : la voiture était propre ? */
export function CleanCarCard() {
  const { firebaseUser } = useAuth();
  const { t } = useLanguage();
  const [ride, setRide] = useState<RideToRate | null>(null);
  const [state, setState] = useState<'ask' | 'sending' | 'thanks' | 'error'>('ask');

  useEffect(() => {
    if (!firebaseUser || !isSupabaseConfigured()) return setRide(null);
    let cancelled = false;
    supabaseApiFetch<{ ride: RideToRate | null }>('/api/v1/rides/to-rate')
      .then((data) => !cancelled && setRide(data.ride))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [firebaseUser]);

  if (!ride) return null;

  const answer = async (clean: boolean) => {
    setState('sending');
    try {
      await supabaseApiFetch(`/api/v1/rides/${encodeURIComponent(ride.id)}/clean`, { method: 'POST', body: JSON.stringify({ clean }) });
      setState('thanks');
      window.setTimeout(() => setRide(null), 1800);
    } catch {
      setState('error');
    }
  };

  return (
    <section aria-live="polite" className="rounded-[24px] bg-[var(--rova-accent-soft)] p-5">
      {state === 'thanks' ? (
        <p className="font-display text-lg font-bold">{t('Merci !', 'Thank you!')}</p>
      ) : (
        <>
          <h2 className="font-display text-xl font-bold">{t('La voiture était propre ?', 'Was the car clean?')}</h2>
          {ride.destination && <p className="mt-0.5 text-sm text-[var(--rova-muted)] truncate">{ride.destination}</p>}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" disabled={state === 'sending'} onClick={() => void answer(true)} className="min-h-[52px] rounded-2xl bg-[var(--rova-accent)] text-white font-bold cursor-pointer disabled:opacity-50">{t('Oui', 'Yes')}</button>
            <button type="button" disabled={state === 'sending'} onClick={() => void answer(false)} className="min-h-[52px] rounded-2xl bg-white font-bold cursor-pointer disabled:opacity-50">{t('Non', 'No')}</button>
          </div>
          {state === 'error' && <p role="alert" className="mt-3 text-sm">{t('Réponse non envoyée. Réessayez.', 'Not sent. Try again.')}</p>}
        </>
      )}
    </section>
  );
}
