import React, { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { photoLabel, PhotoKey } from '../lib/photos';
import { VehicleCategory } from '../types/rova';
import { supabaseApiFetch } from '../lib/supabase';

interface PendingCheck {
  id: string;
  kind: 'signup' | 'refresh';
  createdAt: string;
  driver: { full_name: string; phone: string; vehicle_plate: string; vehicle_model: string | null; vehicle_category: VehicleCategory } | null;
  photos: Array<{ key: PhotoKey; url: string }>;
}

/** L'équipe Rovia valide ou refuse les photos de chaque voiture. */
export function VehicleReviews() {
  const { lang, t } = useLanguage();
  const [checks, setChecks] = useState<PendingCheck[] | null>(null);
  const [error, setError] = useState('');
  const [refusing, setRefusing] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      setChecks((await supabaseApiFetch<{ checks: PendingCheck[] }>('/api/v1/ops/driver-checks')).checks);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Chargement impossible.', 'Could not load.'));
    }
  }, [t]);
  useEffect(() => void load(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const decide = async (id: string, approve: boolean) => {
    setBusy(true);
    setError('');
    try {
      await supabaseApiFetch(`/api/v1/ops/driver-checks/${id}`, { method: 'POST', body: JSON.stringify({ approve, note: approve ? '' : note }) });
      setRefusing(null);
      setNote('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Décision non enregistrée.', 'Decision not saved.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-5">
      <h2 className="font-display text-2xl font-extrabold">{t('Véhicules à vérifier', 'Vehicles to check')}</h2>
      {error && <p role="alert" className="text-[var(--rova-error)] font-semibold">{error}</p>}
      {checks?.length === 0 && <p className="text-[var(--rova-muted)]">{t('Aucun véhicule à vérifier.', 'No vehicle to check.')}</p>}
      {checks?.map((check) => (
        <article key={check.id} className="border-t-2 border-[var(--rova-accent)] pt-4 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h3 className="text-lg font-bold">{check.driver?.vehicle_model} · {check.driver?.vehicle_plate}</h3>
            <p className="text-sm text-[var(--rova-muted)]">{check.driver?.full_name} · {check.driver?.phone} · {check.kind === 'signup' ? t('Inscription', 'Sign-up') : t('Photos du mois', 'Monthly photos')}</p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {check.photos.map(({ key, url }) => (
              <a key={key} href={url} target="_blank" rel="noreferrer" className="block">
                <img src={url} alt={photoLabel(key, check.driver?.vehicle_category)[lang === 'fr' ? 0 : 1]} loading="lazy" className="w-full aspect-[4/3] object-cover rounded-none bg-[var(--rova-surface)]" />
                <span className="block mt-1 text-sm">{photoLabel(key, check.driver?.vehicle_category)[lang === 'fr' ? 0 : 1]}</span>
              </a>
            ))}
          </div>
          {refusing === check.id ? (
            <form onSubmit={(e) => { e.preventDefault(); void decide(check.id, false); }} className="space-y-3">
              <label className="block font-semibold">{t('Que doit-il corriger ?', 'What must be fixed?')}
                <input autoFocus required maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1.5 w-full min-h-[52px] rounded-full bg-[var(--rova-surface)] px-4 text-base font-normal" />
              </label>
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className="min-h-[48px] px-6 rounded-full bg-[var(--rova-accent)] text-white font-bold cursor-pointer disabled:opacity-50">{t('Envoyer le refus', 'Send refusal')}</button>
                <button type="button" onClick={() => setRefusing(null)} className="min-h-[48px] px-6 rounded-full font-bold cursor-pointer">{t('Annuler', 'Cancel')}</button>
              </div>
            </form>
          ) : (
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={() => void decide(check.id, true)} className="min-h-[48px] px-6 rounded-full bg-[var(--rova-accent)] text-white font-bold cursor-pointer disabled:opacity-50">{t('Valider', 'Approve')}</button>
              <button type="button" disabled={busy} onClick={() => { setNote(''); setRefusing(check.id); }} className="min-h-[48px] px-6 rounded-full bg-[var(--rova-surface)] font-bold cursor-pointer">{t('Refuser', 'Refuse')}</button>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}
