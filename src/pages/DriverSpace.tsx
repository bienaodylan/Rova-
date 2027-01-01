import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Camera, Check, Loader2 } from 'lucide-react';
import { RovaWordmark } from '../components/RovaSplashScreen';
import { scrollAppToTop } from '../lib/shell';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { CAR_PHOTOS, DRIVER_PAPERS, photoLabel, PhotoKey, shrinkPhoto } from '../lib/photos';
import { DELIVERY_VEHICLES } from '../lib/delivery';
import { VehicleCategory } from '../types/rova';
import berline from '../assets/cars/berline.webp';
import { getSupabaseClient, supabaseApiFetch } from '../lib/supabase';

interface DriverStatus {
  driver: {
    full_name: string; phone: string; vehicle_plate: string; vehicle_model: string | null; vehicle_category: VehicleCategory;
    approval_status: 'pending' | 'under_review' | 'approved' | 'suspended';
    suspension_reason: 'photos_due' | 'complaints' | 'manual' | null;
    photos_due_at: string | null; completed_deliveries: number;
  } | null;
  check: { kind: 'signup' | 'refresh'; status: 'pending' | 'approved' | 'rejected'; note: string | null } | null;
  clean: number;
  answers: number;
}
interface Upload { key: PhotoKey; path: string; token: string }
type Photos = Partial<Record<PhotoKey, { blob: Blob; url: string }>>;

/** Espace chauffeur : inscription avec photos, puis état de la voiture. */
export function DriverSpace({ onBack, onSignIn }: { onBack: () => void; onSignIn: () => void }) {
  const { firebaseUser } = useAuth();
  const { lang, t } = useLanguage();
  const [status, setStatus] = useState<DriverStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [renew, setRenew] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setStatus(await supabaseApiFetch<DriverStatus>('/api/v1/driver/me'));
      setRenew(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (firebaseUser) void load();
    else setStatus(null);
  }, [firebaseUser, load]);

  const driver = status?.driver;
  const waiting = status?.check?.status === 'pending';
  const signup = !driver || ['pending', 'under_review'].includes(driver.approval_status) && status?.check?.kind !== 'refresh';

  let title = t('Conduisez avec Rovia', 'Drive with Rovia');
  let lead = t('1 000 F par jour. Le reste est à vous.', '1,000 F a day. The rest is yours.');
  if (waiting) {
    title = t('On vérifie votre véhicule', 'We are checking your vehicle');
    lead = t('Vous recevrez la réponse ici.', 'You will get the answer here.');
  } else if (driver?.approval_status === 'approved') {
    title = renew ? t('Nouvelles photos', 'New photos') : t('Votre véhicule est validé', 'Your vehicle is approved');
    lead = `${driver.vehicle_model || ''} · ${driver.vehicle_plate}`;
  } else if (driver?.approval_status === 'suspended') {
    title = t('Compte suspendu', 'Account suspended');
    lead =
      driver.suspension_reason === 'photos_due'
        ? t('Vos photos du mois manquent. Envoyez-les pour reprendre.', 'Your monthly photos are missing. Send them to resume.')
        : driver.suspension_reason === 'complaints'
        ? t('Trois clients ont trouvé la voiture sale. Nettoyez-la et envoyez de nouvelles photos.', 'Three riders found the car dirty. Clean it and send new photos.')
        : t('Contactez l’équipe Rovia.', 'Contact the Rovia team.');
  }

  const due = driver?.photos_due_at ? new Date(driver.photos_due_at) : null;
  const daysLeft = due ? Math.max(0, Math.ceil((due.getTime() - Date.now()) / 86_400_000)) : null;
  const needsForm = Boolean(firebaseUser && status && !waiting && (signup || renew || (driver?.approval_status === 'suspended' && driver.suspension_reason !== 'manual')));

  return (
    <div className="min-h-[var(--app-h)] bg-white text-[var(--rova-ink)]">
      <header className="bg-[var(--rova-accent)] text-white">
        <div className="max-w-xl mx-auto px-5 pt-[calc(var(--safe-top)+0.5rem)] pb-8">
          <div className="flex items-center justify-between min-h-[48px]">
            <button type="button" onClick={onBack} aria-label={t('Retour', 'Back')} className="w-11 h-11 -ml-2 rounded-full flex items-center justify-center cursor-pointer">
              <ArrowLeft className="w-6 h-6" />
            </button>
            <RovaWordmark size="lg" inverse />
          </div>
          <h1 className="mt-7 font-display text-[38px] leading-[1.03] font-extrabold tracking-[-0.03em]">{title}</h1>
          <p className="mt-3 text-base text-white/85">{lead}</p>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-5 pt-7 pb-16">
        {!firebaseUser ? (
          <div className="space-y-7">
            <ol className="space-y-5">
              {[
                [t('Votre véhicule en 4 photos', 'Your vehicle in 4 photos'), t('Voiture, moto, camionnette ou camion', 'Car, motorbike, van or truck')],
                [t('Vos papiers en 4 photos', 'Your papers in 4 photos'), t('Permis, carte grise, assurance…', 'Licence, registration, insurance…')],
                [t('On vérifie, vous roulez', 'We check, you drive'), t('Puis 4 photos chaque mois', 'Then 4 photos every month')],
              ].map(([head, text], i) => (
                <li key={head} className="flex gap-4">
                  <span aria-hidden="true" className="font-display text-[30px] leading-none font-extrabold text-[var(--rova-accent-text)] w-7">{i + 1}</span>
                  <span><span className="block text-lg font-bold leading-tight">{head}</span><span className="block mt-1 text-sm text-[var(--rova-muted)]">{text}</span></span>
                </li>
              ))}
            </ol>
            <button type="button" onClick={onSignIn} className="w-full min-h-[64px] rounded-full bg-[var(--rova-accent)] text-white font-display text-xl font-bold cursor-pointer">{t('Commencer', 'Start')}</button>
          </div>
        ) : failed ? (
          <div role="alert" className="space-y-4">
            <p>{t('Votre espace n’a pas pu s’ouvrir.', 'Your space could not be opened.')}</p>
            <button type="button" onClick={() => void load()} className="min-h-[52px] px-6 rounded-full bg-[var(--rova-surface)] font-bold cursor-pointer">{t('Réessayer', 'Try again')}</button>
          </div>
        ) : !status ? (
          <p role="status" className="flex items-center gap-2"><Loader2 className="w-5 h-5 animate-spin" />{t('Chargement…', 'Loading…')}</p>
        ) : needsForm ? (
          <CheckForm full={signup} driver={driver} note={status.check?.status === 'rejected' ? status.check.note : null} onSent={load} />
        ) : driver?.approval_status === 'approved' ? (
          <div className="space-y-7">
            <dl className="grid grid-cols-2 gap-5">
              <div className="border-t-2 border-[var(--rova-accent)] pt-3">
                <dd className="font-display text-[34px] leading-none font-extrabold">{daysLeft ?? '–'}</dd>
                <dt className="mt-1.5 text-sm text-[var(--rova-muted)]">{t('jours avant les prochaines photos', 'days until the next photos')}</dt>
              </div>
              <div className="border-t-2 border-[var(--rova-accent)] pt-3">
                <dd className="font-display text-[34px] leading-none font-extrabold">{status.answers ? `${status.clean}/${status.answers}` : '–'}</dd>
                <dt className="mt-1.5 text-sm text-[var(--rova-muted)]">{t('clients ont trouvé la voiture propre', 'riders found the car clean')}</dt>
              </div>
            </dl>
            <button type="button" onClick={() => setRenew(true)} className="w-full min-h-[60px] rounded-full bg-[var(--rova-accent)] text-white font-display text-lg font-bold inline-flex items-center justify-center gap-2.5 cursor-pointer">
              <Camera className="w-5 h-5" />{t('Envoyer mes photos du mois', 'Send my monthly photos')}
            </button>
            {due && <p className="text-sm text-[var(--rova-muted)]">{t('À faire avant le', 'Due by')} {due.toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long' })}.</p>}
          </div>
        ) : null}
      </main>
    </div>
  );
}

function CheckForm({ full, driver, note, onSent }: { full: boolean; driver: DriverStatus['driver'] | undefined; note: string | null; onSent: () => Promise<void> }) {
  const { profile } = useAuth();
  const { lang, t } = useLanguage();
  const keys = full ? [...CAR_PHOTOS, ...DRIVER_PAPERS] : CAR_PHOTOS;
  const [form, setForm] = useState({
    fullName: driver?.full_name || profile?.displayName || '', phone: driver?.phone || profile?.phone || '',
    model: driver?.vehicle_model || '', plate: driver?.vehicle_plate || '',
  });
  const [category, setCategory] = useState<VehicleCategory>(driver?.vehicle_category || 'car');
  const [photos, setPhotos] = useState<Photos>({});
  const [sent, setSent] = useState<number | null>(null);
  const [error, setError] = useState('');
  const count = keys.filter((k) => photos[k]).length;
  const ready = count === keys.length && (!full || Object.values(form).every((v) => v.trim()));

  const pick = async (key: PhotoKey, file?: File) => {
    if (!file) return;
    setError('');
    try {
      const blob = await shrinkPhoto(file);
      setPhotos((prev) => {
        if (prev[key]) URL.revokeObjectURL(prev[key]!.url);
        return { ...prev, [key]: { blob, url: URL.createObjectURL(blob) } };
      });
    } catch {
      setError(t('Cette photo ne s’ouvre pas. Prenez-en une autre.', 'This photo cannot be opened. Take another one.'));
    }
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || sent !== null) return;
    setError('');
    setSent(0);
    try {
      const { checkId, bucket, uploads } = await supabaseApiFetch<{ checkId: string; bucket: string; uploads: Upload[] }>('/api/v1/driver/uploads', {
        method: 'POST', body: JSON.stringify({ kind: full ? 'signup' : 'refresh' }),
      });
      const storage = getSupabaseClient()!.storage.from(bucket);
      for (const { key, path, token } of uploads) {
        const { error: failed } = await storage.uploadToSignedUrl(path, token, photos[key]!.blob, { contentType: 'image/jpeg' });
        if (failed) throw new Error(t('Une photo n’est pas partie. Vérifiez votre connexion et réessayez.', 'A photo was not sent. Check your connection and try again.'));
        setSent((n) => (n ?? 0) + 1);
      }
      await supabaseApiFetch('/api/v1/driver/checks', { method: 'POST', body: JSON.stringify({ checkId, category, ...form }) });
      scrollAppToTop();
      await onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Envoi impossible. Réessayez.', 'Could not send. Try again.'));
    } finally {
      setSent(null);
    }
  };

  const field = (name: keyof typeof form, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block">
      <span className="text-sm font-semibold">{label}</span>
      <input required value={form[name]} onChange={(e) => setForm((p) => ({ ...p, [name]: e.target.value }))} {...extra} className="mt-1.5 w-full min-h-[54px] rounded-full bg-[var(--rova-surface)] px-4 text-base" />
    </label>
  );

  const tiles = (list: PhotoKey[]) => (
    <div className="grid grid-cols-2 gap-2.5">
      {list.map((key) => {
        const photo = photos[key];
        const label = photoLabel(key, category)[lang === 'fr' ? 0 : 1];
        return (
          <label key={key} className="relative aspect-[4/3] rounded-none overflow-hidden bg-[var(--rova-accent-soft)] flex flex-col items-center justify-center gap-2 cursor-pointer focus-within:ring-2 focus-within:ring-[var(--rova-ink)]">
            <input type="file" accept="image/*" aria-label={label} onChange={(e) => void pick(key, e.target.files?.[0])} className="sr-only" />
            {photo ? (
              <>
                <img src={photo.url} alt="" className="absolute inset-0 w-full h-full object-cover" />
                <span className="absolute left-2.5 bottom-2.5 rounded-full bg-white px-3 py-1 text-sm font-semibold inline-flex items-center gap-1.5"><Check className="w-4 h-4" />{label}</span>
              </>
            ) : (
              <>
                <Camera aria-hidden="true" className="w-7 h-7 text-[var(--rova-accent-text)]" />
                <span className="font-semibold">{label}</span>
              </>
            )}
          </label>
        );
      })}
    </div>
  );

  return (
    <form onSubmit={send} className="space-y-8">
      {note && <p role="status" className="rounded-none bg-[var(--rova-accent-soft)] px-4 py-3.5"><strong>{t('À corriger : ', 'To fix: ')}</strong>{note}</p>}
      {full && (
        <section className="space-y-4">
          <h2 className="font-display text-2xl font-extrabold">{t('Vous', 'You')}</h2>
          <div role="radiogroup" aria-label={t('Votre véhicule', 'Your vehicle')} className="grid grid-cols-4 gap-2">
            {[{ id: 'car' as VehicleCategory, name: ['Voiture', 'Car'], image: berline }, ...DELIVERY_VEHICLES].map((v) => (
              <button
                key={v.id}
                type="button"
                role="radio"
                aria-checked={category === v.id}
                onClick={() => setCategory(v.id)}
                className={`aspect-square rounded-none p-1 flex flex-col items-center justify-center gap-1.5 cursor-pointer ${category === v.id ? 'bg-[var(--rova-accent)] text-white' : 'bg-[var(--rova-accent-soft)]'}`}
              >
                <img src={v.image} alt="" className="h-9 w-full object-contain" />
                <span className="text-xs font-semibold truncate max-w-full">{v.name[lang === 'fr' ? 0 : 1]}</span>
              </button>
            ))}
          </div>
          {field('fullName', t('Nom et prénom', 'Full name'), { autoComplete: 'name', maxLength: 120 })}
          {field('phone', t('Téléphone', 'Phone'), { type: 'tel', autoComplete: 'tel', placeholder: '07 00 00 00 00', maxLength: 40 })}
          {field('model', t('Marque et modèle', 'Make and model'), { placeholder: category === 'motorcycle' ? 'Yamaha Crux 2021' : category === 'car' ? 'Toyota Corolla 2018' : 'Kia K2700 2016', maxLength: 80 })}
          {field('plate', t('Plaque', 'Plate'), { autoCapitalize: 'characters', maxLength: 20 })}
        </section>
      )}
      <section className="space-y-3">
        <h2 className="font-display text-2xl font-extrabold">{t('Le véhicule', 'The vehicle')}</h2>
        {tiles(CAR_PHOTOS)}
      </section>
      {full && (
        <section className="space-y-3">
          <h2 className="font-display text-2xl font-extrabold">{t('Les papiers', 'The papers')}</h2>
          {tiles(DRIVER_PAPERS)}
          <p className="text-sm text-[var(--rova-muted)]">{t('Vos papiers sont vus seulement par l’équipe Rovia.', 'Only the Rovia team sees your papers.')}</p>
        </section>
      )}
      {error && <p role="alert" className="text-[var(--rova-error)] font-semibold">{error}</p>}
      <button type="submit" disabled={!ready || sent !== null} className="w-full min-h-[64px] rounded-full bg-[var(--rova-accent)] text-white font-display text-xl font-bold inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-45 disabled:cursor-default">
        {sent !== null && <Loader2 className="w-5 h-5 animate-spin" />}
        {sent !== null ? t(`Envoi ${sent} sur ${keys.length}`, `Sending ${sent} of ${keys.length}`) : count < keys.length ? t(`Photos : ${count} sur ${keys.length}`, `Photos: ${count} of ${keys.length}`) : t('Envoyer', 'Send')}
      </button>
    </form>
  );
}
