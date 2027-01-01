import React, { useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider, useMapsLibrary } from '@vis.gl/react-google-maps';
import { ArrowLeft, Banknote, CalendarClock, ChevronRight, Clock, Crosshair, Loader2, MapPin, Search, Smartphone, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { GOOGLE_MAPS_LIBRARIES, useMapsRuntime } from '../context/MapsContext';
import { markGoogleMapsAuthFailed } from '../lib/mapsConfig';
import { useRovaApp } from '../context/RovaAppContext';
import { GeoPlace, PaymentMethod } from '../types/rova';
import { CarModel, CARS, loadCar, loadRecentPlaces, RecentPlace, rememberPlace, saveCar } from '../lib/cars';
import { formatFare, haversineDistanceKm } from '../lib/logistics';
import { CarPicker } from './CarPicker';
import { RovaMap, MapMarkerItem } from './RovaMap';
import { TaxiIllustration } from './TaxiIllustration';

interface RideQuote {
  total: number;
  maximum: number;
  currency: string;
  distanceKm: number;
  durationMin: number;
  estimated: boolean;
}

type Field = 'pickup' | 'destination';

/** Un lieu proposé : adresse complète, ou suggestion Google dont la position se lit au choix. */
interface PlaceOption {
  id: string;
  title: string;
  detail: string;
  lat?: number;
  lng?: number;
  prediction?: google.maps.places.PlacePrediction;
}

const ABIDJAN = { lat: 5.348, lng: -4.017 };

function GooglePlacesBridge({ onReady }: { onReady: (lib: google.maps.PlacesLibrary) => void }) {
  const places = useMapsLibrary('places');
  useEffect(() => {
    if (places) onReady(places);
  }, [places, onReady]);
  return null;
}

/** Commande d'une course : adresses, puis prix fixe et maximum, puis confirmation. */
export function RideComposerSheet() {
  const { lang, t } = useLanguage();
  const { composerOpen, closeComposer, draft, setDraft, submitDelivery, recipients, busy } = useRovaApp();

  const [field, setField] = useState<Field>('destination');
  const [phase, setPhase] = useState<'map' | 'search' | 'fare'>('map');
  const editing = phase === 'search';
  const [car, setCar] = useState<CarModel>(loadCar);
  const [recents, setRecents] = useState<RecentPlace[]>(loadRecentPlaces);
  const mapTouched = useRef(false);
  const pickupPoint = useRef(draft.pickup);
  pickupPoint.current = draft.pickup;
  const [query, setQuery] = useState<Record<Field, string>>({ pickup: '', destination: '' });
  const [results, setResults] = useState<PlaceOption[]>([]);
  const { googleMapsAvailable, browserApiKey } = useMapsRuntime();
  const [places, setPlaces] = useState<google.maps.PlacesLibrary | null>(null);
  const sessionToken = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState('');
  const [quote, setQuote] = useState<RideQuote | null>(null);
  const [quoteError, setQuoteError] = useState('');
  const [quoteAttempt, setQuoteAttempt] = useState(0);
  const [route, setRoute] = useState<[number, number][]>([]);
  const destinationRef = useRef<HTMLInputElement>(null);
  const pickupRef = useRef<HTMLInputElement>(null);
  // Annule une position GPS arrivée après que le client a écrit son départ.
  const locateRun = useRef(0);

  const stop = draft.stops[0];
  const ready = Boolean(draft.pickup.address.trim() && stop?.address.trim());
  const later = draft.timingType === 'scheduled';

  const setPlace = (target: Field, address: string, lat: number, lng: number) => {
    setDraft((prev) =>
      target === 'pickup'
        ? { ...prev, pickup: { ...prev.pickup, address, lat, lng } }
        : { ...prev, stops: [{ ...prev.stops[0], address, lat, lng }] }
    );
    setQuery((prev) => ({ ...prev, [target]: address }));
  };

  const locate = () => {
    if (!navigator.geolocation) {
      setNote(t('Votre appareil ne donne pas sa position. Écrivez votre départ.', 'Location is unavailable. Type your pickup.'));
      return;
    }
    const run = ++locateRun.current;
    mapTouched.current = false;
    setLocating(true);
    setNote('');
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        let address = t('Ma position', 'My location');
        try {
          const res = await fetch(`/api/geo/reverse?lat=${coords.latitude}&lng=${coords.longitude}`);
          const data = await res.json();
          address = data.shortName || data.displayName || data.result?.shortName || data.result?.displayName || address;
        } catch {
          // La position suffit : l'adresse écrite est un confort.
        }
        if (run !== locateRun.current) return;
        setPlace('pickup', address, coords.latitude, coords.longitude);
        setLocating(false);
      },
      () => {
        if (run !== locateRun.current) return;
        setLocating(false);
        setNote(t('Position non trouvée. Écrivez votre départ.', 'Location not found. Type your pickup.'));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  // À l'ouverture : repartir de la course préparée et chercher le point de départ.
  useEffect(() => {
    if (!composerOpen) return;
    const hasBoth = Boolean(draft.pickup.address && draft.stops[0]?.address);
    setQuery({ pickup: draft.pickup.address, destination: draft.stops[0]?.address || '' });
    setPhase(hasBoth ? 'fare' : 'map');
    pickCar(loadCar());
    setRecents(loadRecentPlaces());
    mapTouched.current = false;
    setField('destination');
    setQuote(null);
    setQuoteError('');
    setNote('');
    if (!draft.pickup.address) locate();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeComposer();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composerOpen]);

  useEffect(() => {
    if (phase !== 'search') return;
    const input = field === 'pickup' ? pickupRef.current : destinationRef.current;
    input?.focus();
    // Le curseur ne se place qu'à l'ouverture de la recherche.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Recherche d'adresse
  const text = query[field].trim();
  const chosen = field === 'pickup' ? draft.pickup.address : stop?.address || '';
  useEffect(() => {
    setSearchFailed(false);
    if (!composerOpen || !editing || text.length < 2 || text === chosen) {
      setResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        if (places && googleMapsAvailable) {
          try {
            sessionToken.current ||= new places.AutocompleteSessionToken();
            const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
              input: text,
              sessionToken: sessionToken.current,
              includedRegionCodes: ['ci'],
              locationBias: { center: ABIDJAN, radius: 35000 },
              origin: { lat: draft.pickup.lat, lng: draft.pickup.lng },
              language: lang,
            });
            const found = suggestions.flatMap(({ placePrediction: p }) =>
              p
                ? [{ id: p.placeId, title: p.mainText?.text || p.text.text, detail: p.secondaryText?.text || '', prediction: p }]
                : []
            );
            if (found.length > 0) {
              if (!cancelled) setResults(found.slice(0, 6));
              return;
            }
          } catch (err) {
            // Google Places indisponible : la recherche du serveur prend le relais.
            console.warn('Google Places:', err instanceof Error ? err.message : err);
          }
        }
        const params = new URLSearchParams({ q: text, lat: String(draft.pickup.lat), lng: String(draft.pickup.lng) });
        const res = await fetch(`/api/geo/search?${params}`);
        if (!res.ok) throw new Error('search');
        const data = await res.json();
        if (!cancelled) {
          const list: GeoPlace[] = Array.isArray(data.results) ? data.results : [];
          setResults(
            list.slice(0, 6).map((p) => ({
              id: `${p.lat},${p.lng}`,
              title: p.shortName || p.displayName,
              detail: p.displayName === p.shortName ? '' : p.displayName,
              lat: p.lat,
              lng: p.lng,
            }))
          );
        }
      } catch {
        if (!cancelled) setSearchFailed(true);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [composerOpen, editing, text, chosen, draft.pickup.lat, draft.pickup.lng, places, googleMapsAvailable, lang]);

  // Prix calculé par le serveur, jamais par le téléphone
  useEffect(() => {
    if (!composerOpen || !ready || !stop) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    const pickup = { lat: draft.pickup.lat, lng: draft.pickup.lng };
    const destination = { lat: stop.lat, lng: stop.lng };
    setQuote(null);
    setQuoteError('');
    setRoute([[pickup.lat, pickup.lng], [destination.lat, destination.lng]]);

    fetch('/api/v1/quotes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pickup, stops: [destination], vehicleCategory: 'car', timingType: draft.timingType }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data.quote) {
          setQuoteError(
            (lang === 'en' ? data.errorEn : data.error) || t('Le prix n’a pas pu être calculé.', 'The fare could not be calculated.')
          );
          return;
        }
        setQuote({
          total: data.quote.customerTotal,
          maximum: data.quote.maximumTotal ?? data.quote.customerTotal,
          currency: data.quote.currency,
          distanceKm: data.quote.distanceKm,
          durationMin: data.quote.durationMin,
          estimated: Boolean(data.quote.isFallbackEstimate),
        });
      })
      .catch(() => {
        if (!cancelled) setQuoteError(t('Pas de connexion. Le prix n’a pas pu être calculé.', 'No connection. The fare could not be calculated.'));
      });

    fetch('/api/geo/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ coordinates: [pickup, destination] }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && Array.isArray(data.geometry) && data.geometry.length >= 2) setRoute(data.geometry);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [composerOpen, ready, draft.pickup.lat, draft.pickup.lng, stop?.lat, stop?.lng, draft.timingType, lang, quoteAttempt]);

  const markers = useMemo<MapMarkerItem[]>(() => {
    const list: MapMarkerItem[] = [];
    if (draft.pickup.address) list.push({ id: 'pickup', lat: draft.pickup.lat, lng: draft.pickup.lng, label: draft.pickup.address, kind: 'pickup' });
    if (stop?.address) list.push({ id: 'destination', lat: stop.lat, lng: stop.lng, label: stop.address, kind: 'stop', sequence: 1 });
    return list;
  }, [draft.pickup, stop]);

  if (!composerOpen) return null;

  const choose = (place: { address: string; detail?: string; lat: number; lng: number }) => {
    if (field === 'pickup') {
      locateRun.current += 1;
      setLocating(false);
      setNote('');
    }
    setPlace(field, place.address, place.lat, place.lng);
    setResults([]);
    if (field === 'destination') setRecents(rememberPlace({ address: place.address, detail: place.detail, lat: place.lat, lng: place.lng }));
    const other = field === 'pickup' ? stop?.address : draft.pickup.address;
    if (other) setPhase('fare');
    else setField(field === 'pickup' ? 'destination' : 'pickup');
  };

  const chooseOption = async (option: PlaceOption) => {
    let { lat, lng } = option;
    if (option.prediction) {
      try {
        const place = option.prediction.toPlace();
        await place.fetchFields({ fields: ['location'] });
        lat = place.location?.lat();
        lng = place.location?.lng();
      } catch {
        // Traité juste en dessous
      }
      sessionToken.current = null;
    }
    if (typeof lat !== 'number' || typeof lng !== 'number') {
      setNote(t('Ce lieu ne s’ouvre pas. Choisissez-en un autre.', 'This place could not be opened. Pick another.'));
      return;
    }
    setNote('');
    choose({ address: option.title, detail: option.detail, lat, lng });
  };

  const openSearch = (target: Field) => {
    setField(target);
    setPhase('search');
  };

  const goTo = (place: RecentPlace) => {
    setPlace('destination', place.address, place.lat, place.lng);
    setRecents(rememberPlace(place));
    if (draft.pickup.address) setPhase('fare');
    else openSearch('pickup');
  };

  // Le client déplace la carte sous le repère : le départ suit.
  const movePickup = async (lat: number, lng: number) => {
    if (!mapTouched.current || haversineDistanceKm(lat, lng, pickupPoint.current.lat, pickupPoint.current.lng) < 0.015) return;
    const run = ++locateRun.current;
    setLocating(false);
    setNote('');
    let address = t('Point choisi sur la carte', 'Point on the map');
    try {
      const res = await fetch(`/api/geo/reverse?lat=${lat}&lng=${lng}`);
      const data = await res.json();
      address = data.shortName || data.displayName || address;
    } catch {
      // Le point suffit.
    }
    if (run === locateRun.current) setPlace('pickup', address, lat, lng);
  };

  const pickCar = (next: CarModel) => {
    setCar(next);
    saveCar(next);
    const label = CARS.find((c) => c.id === next)?.fr;
    setDraft((prev) => ({ ...prev, specialHandling: `Voiture souhaitée : ${label}` }));
  };

  const confirm = () => {
    if (!quote || (later && !draft.scheduledFor)) return;
    void submitDelivery(quote.distanceKm, quote.durationMin, quote.total);
  };

  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const payments: Array<{ id: PaymentMethod; label: string; icon: typeof Banknote }> = [
    { id: 'mobile_money', label: 'Wave', icon: Smartphone },
    { id: 'cash', label: t('Espèces', 'Cash'), icon: Banknote },
  ];
  const payment: PaymentMethod = draft.paymentMethod === 'cash' ? 'cash' : 'mobile_money';
  const chip = (on: boolean) =>
    `min-h-[48px] rounded-2xl px-4 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
      on ? 'bg-[var(--rova-ink)] text-white' : 'bg-[var(--rova-surface)] text-[var(--rova-ink)] hover:bg-[var(--rova-surface-2)]'
    }`;

  const addressInput = (target: Field) => (
    <label className="flex items-center gap-3 rounded-2xl bg-[var(--rova-surface)] px-4 min-h-[54px] focus-within:ring-2 focus-within:ring-[var(--rova-ink)]">
      <span
        aria-hidden="true"
        className={target === 'pickup' ? 'w-3 h-3 rounded-full bg-[var(--rova-ink)]' : 'w-3 h-3 rounded-[3px] bg-[var(--rova-accent)]'}
      />
      <input
        ref={target === 'destination' ? destinationRef : pickupRef}
        value={query[target]}
        aria-label={target === 'pickup' ? t('Départ', 'Pickup') : t('Destination', 'Destination')}
        placeholder={
          target === 'pickup'
            ? locating
              ? t('Recherche de votre position…', 'Finding your location…')
              : t('Votre départ', 'Your pickup')
            : t('Votre destination', 'Your destination')
        }
        onFocus={(e) => {
          setField(target);
          e.target.select();
        }}
        onChange={(e) => setQuery((prev) => ({ ...prev, [target]: e.target.value }))}
        className="flex-1 min-w-0 bg-transparent text-base text-[var(--rova-ink)] placeholder:text-[var(--rova-muted)] outline-none focus-visible:!outline-none"
      />
      {query[target] && (
        <button
          type="button"
          aria-label={t('Effacer', 'Clear')}
          onClick={() => {
            setPlace(target, '', draft.pickup.lat, draft.pickup.lng);
            setField(target);
          }}
          className="w-9 h-9 -mr-2 rounded-full flex items-center justify-center text-[var(--rova-muted)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </label>
  );

  const mapScreen = (
    <>
      <div
        className="relative isolate flex-1 min-h-[200px] overflow-hidden bg-[var(--rova-surface)]"
        onPointerDownCapture={() => {
          mapTouched.current = true;
        }}
      >
        <div className="absolute inset-0">
          <RovaMap
            center={[draft.pickup.lat, draft.pickup.lng]}
            zoom={16}
            heightClass="h-full"
            className="h-full !rounded-none !border-0"
            onMapCenterChanged={(lat, lng) => void movePickup(lat, lng)}
          />
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 z-[500] -translate-x-1/2 -translate-y-full flex flex-col items-center">
          <span className="w-11 h-11 rounded-[14px] bg-[var(--rova-ink)] border-2 border-white shadow-lg flex items-center justify-center">
            <span className="w-3 h-3 rounded-full bg-white" />
          </span>
          <span className="w-[3px] h-4 bg-[var(--rova-ink)]" />
        </div>
        <button
          type="button"
          onClick={() => openSearch('pickup')}
          className="absolute z-[1000] left-1/2 -translate-x-1/2 bottom-[calc(50%+76px)] max-w-[calc(100%-7rem)] rounded-2xl bg-white shadow-lg pl-4 pr-2.5 py-2 flex items-center gap-2 text-left cursor-pointer"
        >
          <span className="min-w-0">
            <span className="block text-xs text-[var(--rova-muted)]">{t('Départ', 'Pickup')}</span>
            <span className="block text-[15px] font-semibold truncate">
              {draft.pickup.address || (locating ? t('Recherche de votre position…', 'Finding your location…') : t('Indiquez votre départ', 'Set your pickup'))}
            </span>
          </span>
          <ChevronRight className="w-4 h-4 shrink-0" />
        </button>
        <button type="button" onClick={closeComposer} aria-label={t('Fermer', 'Close')} className="absolute top-3 left-3 z-[1000] w-11 h-11 rounded-full bg-white shadow-md flex items-center justify-center cursor-pointer">
          <X className="w-5 h-5" />
        </button>
        <button type="button" onClick={locate} aria-label={t('Utiliser ma position', 'Use my location')} className="absolute bottom-10 left-3 z-[1000] w-12 h-12 rounded-full bg-white shadow-md flex items-center justify-center cursor-pointer">
          {locating ? <Loader2 className="w-5 h-5 animate-spin" /> : <Crosshair className="w-5 h-5" />}
        </button>
      </div>

      <div className="relative z-10 -mt-6 rounded-t-[28px] bg-white px-4 pt-5 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-4 max-h-[62dvh] overflow-y-auto">
        <CarPicker value={car} onSelect={pickCar} />
        <p className="text-center text-[13px] text-[var(--rova-muted)]">{t('Climatisation, 4 places, même prix', 'Air-conditioned, 4 seats, same price')}</p>
        <button
          type="button"
          onClick={() => openSearch('destination')}
          className="w-full min-h-[60px] rounded-[20px] bg-[var(--rova-ink)] text-white px-5 flex items-center gap-3.5 font-display text-lg font-bold text-left cursor-pointer"
        >
          <Search className="w-5 h-5 shrink-0" />
          {t('Où allez-vous ?', 'Where to?')}
        </button>
        {note && <p role="status" className="text-sm text-[var(--rova-muted)]">{note}</p>}
        {recents.length > 0 && (
          <ul>
            {recents.map((place) => (
              <li key={place.address}>
                <button type="button" onClick={() => goTo(place)} className="w-full min-h-[60px] py-2 flex items-center gap-4 text-left cursor-pointer">
                  <Clock className="w-5 h-5 shrink-0 text-[var(--rova-muted)]" />
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold truncate">{place.address}</span>
                    {place.detail && <span className="block text-xs text-[var(--rova-muted)] truncate">{place.detail}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label={t('Commander une course', 'Book a ride')} className="fixed inset-0 z-[55] bg-white flex flex-col sm:items-center">
      {googleMapsAvailable && browserApiKey && (
        <APIProvider
          apiKey={browserApiKey}
          language={lang}
          region="CI"
          libraries={GOOGLE_MAPS_LIBRARIES}
          authReferrerPolicy="origin"
          onError={(err) => markGoogleMapsAuthFailed(String(err || 'script_load_failed'))}
        >
          <GooglePlacesBridge onReady={setPlaces} />
        </APIProvider>
      )}
      <div className="w-full sm:max-w-xl flex-1 min-h-0 flex flex-col">
        {phase === 'map' ? mapScreen : editing ? (
          <>
            <div className="px-4 pt-3 pb-4 space-y-3">
              <div className="flex items-center gap-2 min-h-[44px]">
                <button type="button" onClick={() => setPhase('map')} aria-label={t('Retour', 'Back')} className="w-11 h-11 -ml-2 rounded-full flex items-center justify-center cursor-pointer">
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <h2 className="font-display text-lg font-bold">{later ? t('Réserver une course', 'Book ahead') : t('Votre trajet', 'Your trip')}</h2>
              </div>
              {addressInput('pickup')}
              {addressInput('destination')}
            </div>
            <div className="flex-1 overflow-y-auto px-4 pb-8">
              {note && <p role="status" className="pb-3 text-sm text-[var(--rova-accent-text)]">{note}</p>}
              {field === 'pickup' && (
                <button type="button" onClick={locate} className="w-full min-h-[56px] flex items-center gap-3 text-left font-semibold text-sm cursor-pointer">
                  {locating ? <Loader2 className="w-5 h-5 animate-spin" /> : <Crosshair className="w-5 h-5" />}
                  {t('Utiliser ma position', 'Use my location')}
                </button>
              )}
              {results.map((place) => {
                return (
                  <button
                    key={place.id}
                    type="button"
                    onClick={() => void chooseOption(place)}
                    className="w-full min-h-[64px] py-2.5 flex items-center gap-3 text-left border-b border-[var(--rova-border)] cursor-pointer"
                  >
                    <MapPin className="w-5 h-5 shrink-0 text-[var(--rova-muted)]" />
                    <span className="min-w-0">
                      <span className="block text-[15px] font-semibold truncate">{place.title}</span>
                      {place.detail && (
                        <span className="block text-xs text-[var(--rova-muted)] truncate">{place.detail}</span>
                      )}
                    </span>
                  </button>
                );
              })}
              {text.length < 2 &&
                recipients.slice(0, 5).map((saved) => (
                  <button
                    key={saved.id}
                    type="button"
                    onClick={() => choose(saved)}
                    className="w-full min-h-[60px] flex items-center gap-3 text-left border-b border-[var(--rova-border)] cursor-pointer"
                  >
                    <MapPin className="w-5 h-5 shrink-0 text-[var(--rova-accent-text)]" />
                    <span className="text-[15px] font-semibold truncate">{saved.name}</span>
                  </button>
                ))}
              {searching && results.length === 0 && <p role="status" className="py-4 text-sm text-[var(--rova-muted)]">{t('Recherche…', 'Searching…')}</p>}
              {searchFailed && <p role="alert" className="py-4 text-sm">{t('La recherche ne répond pas. Vérifiez votre connexion.', 'Search is not responding. Check your connection.')}</p>}
              {!searching && !searchFailed && text.length >= 3 && text !== chosen && results.length === 0 && (
                <p className="py-4 text-sm text-[var(--rova-muted)]">{t('Aucun lieu trouvé. Essayez le quartier ou un repère connu.', 'No place found. Try the area or a landmark.')}</p>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="relative isolate flex-1 min-h-[180px] overflow-hidden bg-[var(--rova-surface)]">
              <div className="absolute inset-0">
              <RovaMap center={[draft.pickup.lat, draft.pickup.lng]} markers={markers} routeCoordinates={route} heightClass="h-full" className="h-full !rounded-none !border-0" />
              </div>
              <button type="button" onClick={() => setPhase('map')} aria-label={t('Retour', 'Back')} className="absolute top-3 left-3 z-[1000] w-11 h-11 rounded-full bg-white shadow-md flex items-center justify-center cursor-pointer">
                <ArrowLeft className="w-5 h-5" />
              </button>
            </div>
            <div className="relative z-10 -mt-6 rounded-t-[28px] bg-white px-4 pt-5 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-4 max-h-[76dvh] overflow-y-auto">
              <button type="button" onClick={() => openSearch('destination')} className="w-full text-left cursor-pointer space-y-2">
                {[draft.pickup.address, stop.address].map((address, i) => (
                  <span key={i} className="flex items-center gap-3 text-[15px] font-semibold">
                    <span aria-hidden="true" className={i === 0 ? 'w-3 h-3 rounded-full bg-[var(--rova-ink)] shrink-0' : 'w-3 h-3 rounded-[3px] bg-[var(--rova-accent)] shrink-0'} />
                    <span className="truncate flex-1">{address}</span>
                    {i === 1 && <span className="text-xs text-[var(--rova-accent-text)] shrink-0">{t('Modifier', 'Edit')}</span>}
                  </span>
                ))}
              </button>

              <div aria-live="polite" className="rounded-[24px] bg-[var(--rova-surface)] text-[var(--rova-ink)] p-5">
                {quote ? (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-display text-[40px] leading-none font-bold tracking-tight tabular-nums">{formatFare(quote.total)}</p>
                      <TaxiIllustration car={car} className="w-32 shrink-0 h-auto -my-3 -mr-2" />
                    </div>
                    <p className="mt-2 text-sm text-[var(--rova-muted)]">
                      {quote.distanceKm.toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB', { maximumFractionDigits: 1 })} km · {quote.durationMin} min
                      {quote.estimated ? ` ${t('(estimation)', '(estimate)')}` : ''}
                    </p>
                    <p className="mt-3 pt-3 border-t border-[var(--rova-border)] text-sm leading-snug">
                      {t('Gros embouteillage : ', 'Heavy traffic: ')}
                      <strong>{formatFare(quote.maximum)} {t('maximum', 'maximum')}</strong>
                      {t('. Péage en plus s’il y en a un.', '. Any toll is extra.')}
                    </p>
                  </>
                ) : quoteError ? (
                  <div role="alert" className="space-y-3">
                    <p className="text-sm">{quoteError}</p>
                    <button type="button" onClick={() => setQuoteAttempt((n) => n + 1)} className="min-h-[44px] px-4 rounded-full bg-white text-[var(--rova-ink)] text-sm font-semibold cursor-pointer">
                      {t('Réessayer', 'Try again')}
                    </button>
                  </div>
                ) : (
                  <p className="flex items-center gap-2 text-sm min-h-[88px]"><Loader2 className="w-4 h-4 animate-spin" />{t('Calcul du prix…', 'Calculating fare…')}</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button type="button" aria-pressed={!later} onClick={() => setDraft((p) => ({ ...p, mode: 'single', timingType: 'instant', scheduledFor: '' }))} className={chip(!later)}>{t('Maintenant', 'Now')}</button>
                <button type="button" aria-pressed={later} onClick={() => setDraft((p) => ({ ...p, mode: 'scheduled', timingType: 'scheduled' }))} className={chip(later)}><CalendarClock className="w-4 h-4" />{t('Plus tard', 'Later')}</button>
              </div>
              {later && (
                <label className="block text-sm font-semibold space-y-1.5">
                  <span>{t('Jour et heure', 'Date and time')}</span>
                  <input type="datetime-local" min={now} value={draft.scheduledFor} onChange={(e) => setDraft((p) => ({ ...p, scheduledFor: e.target.value }))} className="w-full min-h-[50px] rounded-2xl bg-[var(--rova-surface)] px-4 text-base" />
                </label>
              )}

              <div>
                <p className="text-sm font-semibold mb-2">{t('Payer à l’arrivée', 'Pay on arrival')}</p>
                <div className="grid grid-cols-2 gap-2">
                  {payments.map(({ id, label, icon: Icon }) => (
                    <button key={id} type="button" aria-pressed={payment === id} onClick={() => setDraft((p) => ({ ...p, paymentMethod: id }))} className={chip(payment === id)}>
                      <Icon className="w-4 h-4" />{label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={confirm}
                disabled={!quote || busy || (later && !draft.scheduledFor)}
                className="w-full min-h-[58px] rounded-full bg-[var(--rova-accent)] hover:bg-[var(--rova-accent-hover)] text-[var(--rova-on-accent)] font-display text-base font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-default"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {later ? t('Réserver la course', 'Book this ride') : t('Commander', 'Order')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
