import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Crosshair, Loader2, MapPin, Plus, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { DraftStop, useRovaApp } from '../context/RovaAppContext';
import { PlaceOption, usePlaceSearch } from '../hooks/usePlaceSearch';
import { useSuggestions } from '../hooks/useSuggestions';
import { DELIVERY_VEHICLES, isDelivery, MAX_STOPS, validPhone } from '../lib/delivery';
import { locationState, trackPosition } from '../lib/geolocation';
import { formatFare } from '../lib/logistics';
import { namePoint } from '../lib/placeNames';
import { rememberVisit, saveLastPickup } from '../lib/recentPlaces';
import { saveResume } from '../lib/resume';
import { Point } from '../lib/suggestions';
import { PaymentMethod } from '../types/rova';
import { SuggestionList } from './SuggestionList';

interface Price { total: number; distanceKm: number; durationMin: number }

const input = 'w-full min-h-[52px] rounded-full bg-[var(--rova-surface)] px-5 text-base placeholder:text-[var(--rova-muted)]';

/** Livraison : véhicule, adresses, téléphone, quand. Un seul écran, puis « Commander ». */
export function DeliveryComposerSheet() {
  const { lang, t } = useLanguage();
  const { firebaseUser } = useAuth();
  const { composerOpen, closeComposer, draft, setDraft, submitDelivery, busy } = useRovaApp();
  const open = composerOpen && isDelivery(draft.vehicleCategory);

  /** Adresse en cours de recherche : le ramassage, ou l'identifiant d'une livraison. */
  const [target, setTarget] = useState<'pickup' | string | null>(null);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [locating, setLocating] = useState(false);
  const [price, setPrice] = useState<Price | null>(null);
  const [priceError, setPriceError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [missing, setMissing] = useState(false);
  const stopTracking = useRef<() => void>(() => {});
  const run = useRef(0);

  const edited = target === 'pickup' ? draft.pickup : draft.stops.find((s) => s.id === target);
  const search = usePlaceSearch({ active: open && target !== null, text: text.trim(), chosen: edited?.address || '', near: draft.pickup });
  const placesRef = useRef(search.places);
  placesRef.current = search.places;
  const suggestions = useSuggestions(draft.pickup, open, 6);

  const later = draft.timingType === 'scheduled';
  const pay: PaymentMethod = draft.paymentMethod === 'cash' ? 'cash' : 'mobile_money';
  const addressed = Boolean(draft.pickup.address && draft.stops.every((s) => s.address));
  const phones = draft.stops.every((s) => validPhone(s.recipientPhone));
  const points = JSON.stringify([draft.pickup, ...draft.stops].map(({ lat, lng }) => ({ lat, lng })));

  const setStop = (id: string, change: Partial<DraftStop>) =>
    setDraft((prev) => ({ ...prev, stops: prev.stops.map((s) => (s.id === id ? { ...s, ...change } : s)) }));

  const setPickup = (address: string, { lat, lng }: Point) => {
    saveLastPickup({ lat, lng });
    setDraft((prev) => ({ ...prev, pickup: { ...prev.pickup, address, lat, lng } }));
  };

  const cancelLocate = () => {
    run.current += 1;
    stopTracking.current();
    setLocating(false);
  };

  const locate = () => {
    cancelLocate();
    const mine = run.current;
    setNote('');
    setLocating(true);
    stopTracking.current = trackPosition({
      onFix: () => {},
      onDone: async (fix) => {
        const name = await namePoint(fix, placesRef.current, t('Ma position', 'My location'));
        if (mine !== run.current) return;
        setLocating(false);
        setPickup(name, fix);
        setTarget((current) => (current === 'pickup' ? null : current));
      },
      onError: () => {
        if (mine !== run.current) return;
        setLocating(false);
        setNote(t('Position introuvable. Écrivez l’adresse.', 'Location not found. Type the address.'));
      },
    });
  };

  useEffect(() => {
    if (!open) return;
    setTarget(null);
    setNote('');
    setMissing(false);
    let gone = false;
    // Position déjà autorisée : le ramassage se remplit tout seul.
    if (!draft.pickup.address) void locationState().then((state) => !gone && state === 'granted' && locate());
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeComposer();
    window.addEventListener('keydown', onKey);
    return () => {
      gone = true;
      cancelLocate();
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Prix calculé par le serveur, jamais par le téléphone
  useEffect(() => {
    setPrice(null);
    setPriceError('');
    if (!open || !addressed) return;
    let cancelled = false;
    const [pickup, ...stops] = JSON.parse(points) as Point[];
    fetch('/api/v1/quotes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pickup, stops, vehicleCategory: draft.vehicleCategory, timingType: draft.timingType }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data.quote) setPriceError((lang === 'en' ? data.errorEn : data.error) || t('Le prix n’a pas pu être calculé.', 'The price could not be calculated.'));
        else setPrice({ total: data.quote.customerTotal, distanceKm: data.quote.distanceKm, durationMin: data.quote.durationMin });
      })
      .catch(() => !cancelled && setPriceError(t('Pas de connexion. Le prix n’a pas pu être calculé.', 'No connection. The price could not be calculated.')));
    return () => {
      cancelled = true;
    };
  }, [open, addressed, points, draft.vehicleCategory, draft.timingType, lang, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  const edit = (next: string, address: string) => {
    setTarget(next);
    setText(address);
    setNote('');
  };

  const choose = (address: string, point: Point) => {
    if (target === 'pickup') {
      cancelLocate();
      setPickup(address, point);
    } else if (target) setStop(target, { address, lat: point.lat, lng: point.lng });
    setTarget(null);
  };

  const chooseOption = async (option: PlaceOption) => {
    const point = await search.resolve(option);
    if (point) choose(option.title, point);
    else setNote(t('Ce lieu ne s’ouvre pas. Choisissez-en un autre.', 'This place could not be opened. Pick another.'));
  };

  const addStop = () => {
    const id = `stop_${Date.now()}`;
    setDraft((prev) => ({
      ...prev,
      mode: 'multi',
      stops: [...prev.stops, { id, recipientName: '', recipientPhone: '', address: '', landmark: '', instructions: '', packageRef: '', lat: prev.pickup.lat, lng: prev.pickup.lng }],
    }));
    edit(id, '');
  };

  const confirm = () => {
    if (!price || !phones || (later && !draft.scheduledFor)) {
      setMissing(true);
      return;
    }
    draft.stops.forEach((s) => rememberVisit({ address: s.address, lat: s.lat, lng: s.lng }));
    if (!firebaseUser) saveResume({ ride: draft });
    void submitDelivery(price.distanceKm, price.durationMin, price.total);
  };

  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const tr = lang === 'fr' ? 0 : 1;

  const addressRow = (id: 'pickup' | string, label: string, address: string, hint: string) => (
    <button type="button" onClick={() => edit(id, address)} className="w-full min-h-[60px] rounded-full bg-[var(--rova-surface)] pl-5 pr-4 flex items-center gap-3.5 text-left cursor-pointer">
      <span aria-hidden="true" className={`w-3 h-3 shrink-0 bg-[var(--rova-accent)] ${id === 'pickup' ? 'rounded-full' : 'rounded-none'}`} />
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-[var(--rova-muted)]">{label}</span>
        <span className={`block truncate font-semibold ${address ? '' : 'text-[var(--rova-accent-text)]'}`}>{address || hint}</span>
      </span>
      <ChevronRight className="w-4 h-4 shrink-0" />
    </button>
  );

  const choice = <T extends string>(label: string, value: T, options: Array<[T, string]>, onPick: (next: T) => void) => (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-1 rounded-full bg-[var(--rova-surface)] p-1">
      {options.map(([id, name]) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} onClick={() => onPick(id)} className={`min-h-[46px] rounded-full text-[15px] font-semibold cursor-pointer ${value === id ? 'bg-[var(--rova-accent)] text-white' : ''}`}>
          {name}
        </button>
      ))}
    </div>
  );

  const searchScreen = (
    <>
      <header className="shrink-0 bg-[var(--rova-accent)] text-white px-4 pt-[calc(var(--safe-top)+0.5rem)] pb-5 space-y-2.5">
        <div className="flex items-center gap-2 min-h-[44px]">
          <button type="button" onClick={() => setTarget(null)} aria-label={t('Retour', 'Back')} className="w-11 h-11 -ml-2 rounded-full flex items-center justify-center cursor-pointer">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="font-display text-lg font-bold">{target === 'pickup' ? t('Où prendre le colis ?', 'Where is the parcel?') : t('Où livrer ?', 'Where to deliver?')}</h2>
        </div>
        <label className="flex items-center rounded-full bg-white text-[var(--rova-ink)] px-5 min-h-[54px]">
          <input
            key={target}
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={(e) => e.target.select()}
            aria-label={t('Adresse', 'Address')}
            placeholder={t('Quartier, rue, repère connu', 'Area, street, landmark')}
            className="flex-1 min-w-0 bg-transparent text-base placeholder:text-[var(--rova-muted)] outline-none focus-visible:!outline-none"
          />
          {text && (
            <button type="button" onClick={() => setText('')} aria-label={t('Effacer', 'Clear')} className="w-9 h-9 -mr-3 rounded-full flex items-center justify-center text-[var(--rova-muted)] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          )}
        </label>
      </header>
      <div className="flex-1 overflow-y-auto px-4 pt-2 pb-8">
        {note && <p role="status" className="py-2 text-sm font-semibold">{note}</p>}
        {target === 'pickup' && (
          <button type="button" onClick={locate} className="w-full min-h-[60px] flex items-center gap-3.5 text-left font-semibold cursor-pointer">
            <span className="w-10 h-10 rounded-full bg-[var(--rova-accent)] text-white flex items-center justify-center shrink-0">
              {locating ? <Loader2 className="w-5 h-5 animate-spin" /> : <Crosshair className="w-5 h-5" />}
            </span>
            {t('Ma position', 'My location')}
          </button>
        )}
        {search.options.map((place) => (
          <button key={place.id} type="button" onClick={() => void chooseOption(place)} className="w-full min-h-[64px] py-2.5 flex items-center gap-3 text-left border-b border-[var(--rova-border)] cursor-pointer">
            <MapPin className="w-5 h-5 shrink-0 text-[var(--rova-accent-text)]" />
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold truncate">{place.title}</span>
              {place.detail && <span className="block text-sm text-[var(--rova-muted)] truncate">{place.detail}</span>}
            </span>
          </button>
        ))}
        {(text.trim().length < 2 || text.trim() === edited?.address) && <SuggestionList items={suggestions} onSelect={(place) => choose(place.address, place)} />}
        {search.searching && search.options.length === 0 && <p role="status" className="py-4 text-sm text-[var(--rova-muted)]">{t('Recherche…', 'Searching…')}</p>}
        {search.searchFailed && <p role="alert" className="py-4 text-sm">{t('La recherche ne répond pas. Vérifiez votre connexion.', 'Search is not responding. Check your connection.')}</p>}
        {!search.searching && !search.searchFailed && text.trim().length >= 3 && text.trim() !== edited?.address && search.options.length === 0 && (
          <p className="py-4 text-sm text-[var(--rova-muted)]">{t('Aucun lieu trouvé. Essayez le quartier ou un repère connu.', 'No place found. Try the area or a landmark.')}</p>
        )}
      </div>
    </>
  );

  const formScreen = (
    <>
      <header className="shrink-0 bg-[var(--rova-accent)] text-white px-4 pt-[calc(var(--safe-top)+0.5rem)] pb-3">
          <div className="flex items-center gap-2 min-h-[44px]">
            <button type="button" onClick={closeComposer} aria-label={t('Fermer', 'Close')} className="w-11 h-11 -ml-2 rounded-full flex items-center justify-center cursor-pointer">
              <X className="w-6 h-6" />
            </button>
            <h1 className="font-display text-2xl font-extrabold">{t('Livraison', 'Delivery')}</h1>
          </div>
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="bg-[var(--rova-accent)] text-white px-4 pb-5">
          <div role="radiogroup" aria-label={t('Véhicule', 'Vehicle')} className="grid grid-cols-3 gap-2">
            {DELIVERY_VEHICLES.map((v) => {
              const on = draft.vehicleCategory === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setDraft((prev) => ({ ...prev, vehicleCategory: v.id, packageSize: v.id === 'motorcycle' ? 'small' : v.id === 'truck' ? 'bulk' : 'large' }))}
                  className={`rounded-none px-2 pt-3 pb-2.5 text-center cursor-pointer ${on ? 'bg-white text-[var(--rova-ink)]' : 'bg-white/12 text-white'}`}
                >
                  <img src={v.image} alt="" className="h-14 w-full object-contain" />
                  <span className="mt-2 block text-[15px] font-bold leading-tight">{v.name[tr]}</span>
                  <span className={`block text-xs ${on ? 'text-[var(--rova-muted)]' : 'text-white/80'}`}>{v.load[tr]}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="px-4 py-5 space-y-6">
          <section className="space-y-2">
            {addressRow('pickup', t('Ramassage', 'Pickup'), draft.pickup.address, locating ? t('On vous localise…', 'Locating you…') : t('Où prendre le colis ?', 'Where is the parcel?'))}
            {draft.stops.map((stop, i) => {
              const label = draft.stops.length > 1 ? `${t('Livraison', 'Delivery')} ${i + 1}` : t('Livraison', 'Delivery');
              return (
                <div key={stop.id} className="space-y-2">
                  <div className="flex items-center gap-1">
                    <div className="flex-1 min-w-0">{addressRow(stop.id, label, stop.address, t('Où livrer ?', 'Where to deliver?'))}</div>
                    {draft.stops.length > 1 && (
                      <button type="button" aria-label={`${t('Retirer', 'Remove')} ${label}`} onClick={() => setDraft((prev) => ({ ...prev, stops: prev.stops.filter((s) => s.id !== stop.id) }))} className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center cursor-pointer">
                        <X className="w-5 h-5" />
                      </button>
                    )}
                  </div>
                  {stop.address && (
                    <div>
                      <input
                        type="tel"
                        value={stop.recipientPhone}
                        onChange={(e) => setStop(stop.id, { recipientPhone: e.target.value })}
                        maxLength={40}
                        aria-label={`${t('Téléphone du client', 'Recipient phone')}, ${label}`}
                        aria-invalid={missing && !validPhone(stop.recipientPhone)}
                        placeholder={t('Téléphone du client', 'Recipient phone')}
                        className={input}
                      />
                      {missing && !validPhone(stop.recipientPhone) && <p role="alert" className="mt-1.5 px-5 text-sm font-semibold text-[var(--rova-error)]">{t('Le livreur doit pouvoir l’appeler.', 'The courier must be able to call.')}</p>}
                    </div>
                  )}
                </div>
              );
            })}
            {draft.stops.length < MAX_STOPS && draft.stops.every((s) => s.address) && (
              <button type="button" onClick={addStop} className="min-h-[48px] pr-4 inline-flex items-center gap-3 font-bold cursor-pointer">
                <span className="w-10 h-10 rounded-full bg-[var(--rova-accent-soft)] text-[var(--rova-accent-text)] flex items-center justify-center"><Plus className="w-5 h-5" /></span>
                {t('Ajouter une adresse', 'Add an address')}
              </button>
            )}
          </section>

          <section className="space-y-2">
            <input value={draft.packageType} onChange={(e) => setDraft((prev) => ({ ...prev, packageType: e.target.value }))} maxLength={80} aria-label={t('Contenu du colis', 'Parcel content')} placeholder={t('Contenu : habits, 2 cartons…', 'Content: clothes, 2 boxes…')} className={input} />
            {choice(t('Quand', 'When'), later ? 'scheduled' : 'instant', [['instant', t('Maintenant', 'Now')], ['scheduled', t('Planifier', 'Schedule')]], (next) =>
              setDraft((prev) => ({ ...prev, timingType: next, scheduledFor: next === 'instant' ? '' : prev.scheduledFor })))}
            {later && (
              <div>
                <input type="datetime-local" min={now} value={draft.scheduledFor} onChange={(e) => setDraft((prev) => ({ ...prev, scheduledFor: e.target.value }))} aria-label={t('Jour et heure du ramassage', 'Pickup date and time')} className={input} />
                {missing && !draft.scheduledFor && <p role="alert" className="mt-1.5 px-5 text-sm font-semibold text-[var(--rova-error)]">{t('Choisissez le jour et l’heure.', 'Pick a date and time.')}</p>}
              </div>
            )}
            {choice(t('Paiement', 'Payment'), pay, [['mobile_money', 'Wave'], ['cash', t('Espèces', 'Cash')]], (next) => setDraft((prev) => ({ ...prev, paymentMethod: next })))}
          </section>
        </div>
      </div>

      <footer className="shrink-0 border-t border-[var(--rova-border)] bg-white px-4 pt-3 pb-[max(1rem,var(--safe-bottom))]">
        <div aria-live="polite">
          {priceError ? (
            <p role="alert" className="pb-3 text-sm flex items-center justify-between gap-3">
              {priceError}
              <button type="button" onClick={() => setAttempt((n) => n + 1)} className="min-h-[44px] px-4 rounded-full bg-[var(--rova-surface)] font-semibold shrink-0 cursor-pointer">{t('Réessayer', 'Try again')}</button>
            </p>
          ) : price ? (
            <p className="pb-3 flex items-baseline justify-between gap-3">
              <span className="font-display text-[34px] leading-none font-bold tracking-tight tabular-nums">{formatFare(price.total)}</span>
              <span className="text-sm text-[var(--rova-muted)]">{t('Prix fixe', 'Fixed price')} · {price.distanceKm.toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB', { maximumFractionDigits: 1 })} km</span>
            </p>
          ) : addressed ? (
            <p className="pb-3 h-[46px] flex items-center gap-2 text-sm"><Loader2 className="w-4 h-4 animate-spin" />{t('Calcul du prix…', 'Calculating price…')}</p>
          ) : null}
        </div>
        <button type="button" onClick={confirm} disabled={!price || busy} className="w-full min-h-[62px] rounded-full bg-[var(--rova-accent)] text-white font-display text-xl font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-default">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {later ? t('Planifier la livraison', 'Schedule delivery') : t('Commander', 'Order')}
        </button>
      </footer>
    </>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label={t('Livraison', 'Delivery')} className="fixed inset-0 z-[55] bg-white flex flex-col sm:items-center">
      {search.mapsLoader}
      <div className="w-full sm:max-w-xl flex-1 min-h-0 flex flex-col">{target === null ? formScreen : searchScreen}</div>
    </div>
  );
}
