import React, { useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider, useMapsLibrary } from '@vis.gl/react-google-maps';
import { ArrowLeft, Banknote, CalendarClock, ChevronRight, ChevronsUpDown, Crosshair, Loader2, MapPin, Search, Smartphone, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { GOOGLE_MAPS_LIBRARIES, useMapsRuntime } from '../context/MapsContext';
import { markGoogleMapsAuthFailed } from '../lib/mapsConfig';
import { useRovaApp } from '../context/RovaAppContext';
import { GeoPlace, PaymentMethod } from '../types/rova';
import { loadVisits, rememberVisit, saveLastPickup } from '../lib/recentPlaces';
import { distanceKm, matchKnown, Suggestion } from '../lib/suggestions';
import { Fix, followPosition, locationState, recentFix, trackPosition, zoomFor } from '../lib/geolocation';
import { CollapsibleSheet } from './CollapsibleSheet';
import { isMergedZone, namePlace, namePoint, streetName, tidyName } from '../lib/placeNames';
import { useSuggestions } from '../hooks/useSuggestions';
import { formatFare, haversineDistanceKm } from '../lib/logistics';
import { useAuth } from '../context/AuthContext';
import { clearResume, readResume, saveResume } from '../lib/resume';
import { SuggestionList } from './SuggestionList';
import { RovaMap, MapMarkerItem } from './RovaMap';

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
  km?: number;
  lat?: number;
  lng?: number;
  prediction?: google.maps.places.PlacePrediction;
}

const ABIDJAN = { lat: 5.348, lng: -4.017 };
const FAR_KM = 45;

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
  const { composerOpen, openComposer, closeComposer, draft, setDraft, submitDelivery, recipients, busy } = useRovaApp();

  const { firebaseUser, profile } = useAuth();

  // Retour de connexion : on rouvre la course telle qu'elle était, sur son prix.
  useEffect(() => {
    if (!firebaseUser || !profile) return;
    const resume = readResume();
    if (!resume || !('ride' in resume)) return;
    clearResume();
    openComposer('single');
    setDraft(resume.ride);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser?.uid, Boolean(profile)]);

  const [field, setField] = useState<Field>('destination');
  const [phase, setPhase] = useState<'map' | 'search' | 'fare'>('map');
  const editing = phase === 'search';
  const suggestions = useSuggestions(draft.pickup, composerOpen, 6);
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
  const [refused, setRefused] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(true);
  const [me, setMe] = useState<Fix | null>(null);
  /** Recherche du nom en cours : on le dit, au lieu d'afficher un nom vague. */
  const [naming, setNaming] = useState<number | null>(null);
  const [focus, setFocus] = useState<{ zoom: number } | undefined>();
  /** Précision du GPS qui a placé le départ ; null dès que la personne le choisit elle-même. */
  const gpsPin = useRef<number | null>(null);
  const stopTracking = useRef<() => void>(() => {});
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const hasDestination = useRef(false);
  hasDestination.current = Boolean(draft.stops[0]?.address);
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

  const setPlace = (target: Field, address: string, lat: number, lng: number, landmark = '') => {
    if (target === 'pickup' && address) saveLastPickup({ lat, lng });
    setDraft((prev) =>
      target === 'pickup'
        ? { ...prev, pickup: { ...prev.pickup, address, landmark, lat, lng } }
        : { ...prev, stops: [{ ...prev.stops[0], address, lat, lng }] }
    );
    setQuery((prev) => ({ ...prev, [target]: address }));
  };

  const cancelLocate = () => {
    locateRun.current += 1;
    gpsPin.current = null;
    setNaming(null);
    stopTracking.current();
    setLocating(false);
  };

  /** Place le départ tout de suite, puis lui donne un nom que l'on comprend. */
  const pinPickup = async (run: number, point: { lat: number; lng: number }, accuracy = 0) => {
    setNaming(run);
    const { title, detail } = await namePoint(point, { google: googleMapsAvailable, fallback: accuracy ? t('Ma position', 'My location') : t('Point sur la carte', 'Point on the map'), accuracy });
    setNaming((current) => (current === run ? null : current));
    if (run === locateRun.current) setPlace('pickup', title, point.lat, point.lng, detail);
  };

  const locate = () => {
    cancelLocate();
    const run = locateRun.current;
    mapTouched.current = false;
    setRefused(false);
    setNote('');

    const known = recentFix();
    if (known && known.accuracy <= 60 && distanceKm(known, ABIDJAN) <= FAR_KM) {
      setPlace('pickup', t('Ma position', 'My location'), known.lat, known.lng);
      setFocus({ zoom: zoomFor(known) });
      gpsPin.current = known.accuracy;
      void pinPickup(run, known, known.accuracy);
      if (phaseRef.current === 'search' && hasDestination.current) setPhase('fare');
      return;
    }

    setLocating(true);
    const fail = (message: string) => {
      setLocating(false);
      setSheetOpen(true);
      setNote(message);
      // Une destination est déjà choisie : il ne manque que le départ.
      if (phaseRef.current === 'fare') {
        setField('pickup');
        setPhase('search');
      }
    };
    stopTracking.current = trackPosition({
      onFix: (fix) => {
        setMe(fix);
        setFocus({ zoom: zoomFor(fix) });
        if (run !== locateRun.current || distanceKm(fix, ABIDJAN) > FAR_KM) return;
        setPlace('pickup', t('Ma position', 'My location'), fix.lat, fix.lng);
      },
      onDone: (fix) => {
        if (run !== locateRun.current) return;
        if (distanceKm(fix, ABIDJAN) > FAR_KM) {
          fail(t('Vous êtes hors d’Abidjan. Écrivez le lieu de départ.', 'You are outside Abidjan. Type the pickup place.'));
          return;
        }
        setLocating(false);
        if (fix.accuracy > 120) setNote(t('Position approximative. Bougez la carte pour préciser.', 'Approximate location. Move the map to adjust.'));
        gpsPin.current = fix.accuracy;
        void pinPickup(run, fix, fix.accuracy);
        if (phaseRef.current === 'search' && hasDestination.current) setPhase('fare');
      },
      onError: (reason) => {
        if (run !== locateRun.current) return;
        setRefused(reason === 'denied');
        fail(reason === 'denied' ? (phaseRef.current === 'map' ? '' : t('Position bloquée. Écrivez votre départ.', 'Location blocked. Type your pickup.')) : t('Position introuvable. Écrivez votre départ ou bougez la carte.', 'Location not found. Type your pickup or move the map.'));
      },
    });
  };

  // Point bleu : suit la personne dès que la position est autorisée.
  const located = Boolean(me);
  useEffect(() => {
    if (!composerOpen || phase === 'search') return;
    let stop = () => {};
    let gone = false;
    const start = () => {
      stop = followPosition((fix) => {
        setMe(fix);
        // Le GPS s'est affiné depuis : le départ suit, tant que la personne n'y a pas touché.
        if (gpsPin.current === null || mapTouched.current || fix.accuracy > gpsPin.current * 0.6) return;
        gpsPin.current = fix.accuracy;
        setFocus({ zoom: zoomFor(fix) });
        void pinPickup(locateRun.current, fix, fix.accuracy);
      });
    };
    if (located) start();
    else void locationState().then((state) => !gone && state === 'granted' && start());
    return () => {
      gone = true;
      stop();
    };
  }, [composerOpen, phase === 'search', located]); // eslint-disable-line react-hooks/exhaustive-deps

  // À l'ouverture : repartir de la course préparée et chercher le point de départ.
  useEffect(() => {
    if (!composerOpen) return;
    const hasBoth = Boolean(draft.pickup.address && draft.stops[0]?.address);
    setQuery({ pickup: draft.pickup.address, destination: draft.stops[0]?.address || '' });
    setPhase(hasBoth ? 'fare' : 'map');
    mapTouched.current = false;
    setSheetOpen(true);
    setMe(recentFix());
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
      stopTracking.current();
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
              locationBias: { center: { lat: draft.pickup.lat, lng: draft.pickup.lng }, radius: 20000 },
              origin: { lat: draft.pickup.lat, lng: draft.pickup.lng },
              language: lang,
            });
            const found = suggestions.flatMap(({ placePrediction: p }) =>
              p
                ? [{ id: p.placeId, title: tidyName(p.mainText?.text || p.text.text), detail: (p.secondaryText?.text || '').replace(/,? ?Côte d['’]Ivoire$/, ''), km: p.distanceMeters ? p.distanceMeters / 1000 : undefined, prediction: p }]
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
        const params = new URLSearchParams({ q: text, countrycodes: 'ci', lat: String(draft.pickup.lat), lng: String(draft.pickup.lng) });
        const res = await fetch(`/api/geo/search?${params}`);
        if (!res.ok) throw new Error('search');
        const data = await res.json();
        if (!cancelled) {
          const list: GeoPlace[] = Array.isArray(data.results) ? data.results : [];
          setResults(
            list.slice(0, 6).map((p) => ({
              id: `${p.lat},${p.lng}`,
              title: tidyName(p.landmark || p.shortName || p.displayName),
              detail: p.displayName.replace(/, Abidjan.*$/, ''),
              km: distanceKm(draft.pickup, p),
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

  // Les lieux déjà connus répondent tout de suite, Google complète dessous.
  const instant: PlaceOption[] = editing && text.length >= 2 && text !== chosen
    ? matchKnown(text, { visits: loadVisits(), saved: recipients }).map((p) => ({ id: `k:${p.lat},${p.lng}`, ...p, km: distanceKm(draft.pickup, p) }))
    : [];
  const sameName = (a: string, b: string) => a.localeCompare(b, 'fr', { sensitivity: 'base' }) === 0;
  const options = [...instant, ...results.filter((place) => !instant.some((known) => sameName(known.title, place.title)))].slice(0, 7).filter((place) => !isMergedZone(place.title));

  const choose = (place: { address: string; detail?: string; lat: number; lng: number }) => {
    if (field === 'pickup') {
      cancelLocate();
      setRefused(false);
      setNote('');
    }
    setPlace(field, place.address, place.lat, place.lng);
    setResults([]);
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

  const goTo = (place: Suggestion) => {
    setNote('');
    setPlace('destination', place.address, place.lat, place.lng);
    if (draft.pickup.address || locating) setPhase('fare');
    else openSearch('pickup');
  };

  // Le client déplace la carte sous le repère : le départ suit.
  const movePickup = async (lat: number, lng: number) => {
    if (!mapTouched.current) return;
    if (haversineDistanceKm(lat, lng, pickupPoint.current.lat, pickupPoint.current.lng) < 0.015 && draft.pickup.address) {
      setNaming(null);
      return;
    }
    cancelLocate();
    setRefused(false);
    setNote('');
    // Plusieurs petits gestes de suite ne comptent que pour un.
    const run = locateRun.current;
    setNaming(run);
    await new Promise((done) => window.setTimeout(done, 350));
    if (run === locateRun.current) await pinPickup(run, { lat, lng });
  };

  // Un lieu touché sur la carte devient le départ, avec son vrai nom.
  const pickOnMap = async (placeId: string, lat: number, lng: number) => {
    cancelLocate();
    setRefused(false);
    setNote('');
    mapTouched.current = false;
    const run = locateRun.current;
    setNaming(run);
    const [name, label] = await Promise.all([namePlace(placeId), namePoint({ lat, lng }, { google: googleMapsAvailable, fallback: t('Point sur la carte', 'Point on the map') })]);
    setNaming(null);
    if (run !== locateRun.current) return;
    setPlace('pickup', name || label.title, lat, lng, name && label.title !== name && streetName(label.title) ? [label.title, label.detail.split(', ').pop()].filter(Boolean).join(', ') : label.detail);
  };

  const confirm = () => {
    if (!quote || (later && !draft.scheduledFor)) return;
    if (stop) rememberVisit({ address: stop.address, lat: stop.lat, lng: stop.lng });
    if (!firebaseUser) saveResume({ ride: draft });
    void submitDelivery(quote.distanceKm, quote.durationMin, quote.total);
  };

  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const payments: Array<{ id: PaymentMethod; label: string; icon: typeof Banknote }> = [
    { id: 'mobile_money', label: 'Wave', icon: Smartphone },
    { id: 'cash', label: t('Espèces', 'Cash'), icon: Banknote },
  ];
  const payment: PaymentMethod = draft.paymentMethod === 'cash' ? 'cash' : 'mobile_money';
  const pay = payments.find((p) => p.id === payment) ?? payments[0];
  const PayIcon = pay.icon;
  const option = 'min-h-[60px] rounded-full bg-[var(--rova-surface)] px-4 flex items-center gap-3 text-left text-[15px] leading-tight cursor-pointer';

  const addressInput = (target: Field) => (
    <label className="flex items-center gap-3 rounded-full bg-white text-[var(--rova-ink)] px-4 min-h-[54px] focus-within:ring-2 focus-within:ring-white focus-within:ring-offset-2 focus-within:ring-offset-[var(--rova-accent)]">
      <span
        aria-hidden="true"
        className={target === 'pickup' ? 'w-3 h-3 rounded-full bg-[var(--rova-accent)]' : 'w-3 h-3 rounded-none bg-[var(--rova-accent)]'}
      />
      <input
        ref={target === 'destination' ? destinationRef : pickupRef}
        value={query[target]}
        aria-label={target === 'pickup' ? t('Départ', 'Pickup') : t('Destination', 'Destination')}
        placeholder={
          target === 'pickup'
            ? locating
              ? t('On vous localise…', 'Locating you…')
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
            if (target === 'pickup') cancelLocate();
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

  const locationHelp = (
    <div role="status" className="mt-3 shrink-0 rounded-none bg-[var(--rova-accent-soft)] px-4 py-3.5">
      <p className="font-bold">{t('Votre position est bloquée', 'Your location is blocked')}</p>
      <p className="mt-0.5 text-sm">
        {/iPhone|iPad/.test(navigator.userAgent)
          ? t('Réglages → Confidentialité → Service de localisation → Safari → « Lorsque l’app est active ».', 'Settings → Privacy → Location Services → Safari → “While Using the App”.')
          : t('Touchez le cadenas à côté de l’adresse du site, puis autorisez « Position ».', 'Tap the lock next to the site address, then allow “Location”.')}
      </p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => openSearch('pickup')} className="min-h-[46px] flex-1 rounded-full bg-[var(--rova-accent)] text-white font-bold cursor-pointer">{t('Écrire mon départ', 'Type my pickup')}</button>
        <button type="button" onClick={locate} className="min-h-[46px] px-5 rounded-full bg-white font-bold cursor-pointer">{t('Réessayer', 'Try again')}</button>
      </div>
    </div>
  );

  const mapScreen = (
    <>
      <div
        className="relative isolate flex-1 min-h-[200px] overflow-hidden bg-[var(--rova-surface)]"
        onPointerDownCapture={() => {
          mapTouched.current = true;
        }}
      >
        <div aria-hidden="true" className="rova-status-veil" />
        <div className="absolute inset-x-0 top-0 bottom-6">
          <RovaMap
            center={[draft.pickup.lat, draft.pickup.lng]}
            zoom={16}
            focus={focus}
            onMoveStart={() => {
              cancelLocate();
              setNaming(locateRun.current);
            }}
            onPlaceTapped={(id, lat, lng) => void pickOnMap(id, lat, lng)}
            heightClass="h-full"
            className="h-full !rounded-none !border-0"
            me={me}
            onMapCenterChanged={(lat, lng) => void movePickup(lat, lng)}
          />
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-[calc(50%-12px)] z-[500] -translate-x-1/2 -translate-y-full flex flex-col items-center">
          <span className="w-11 h-11 rounded-none bg-[var(--rova-accent)] border-2 border-white shadow-lg flex items-center justify-center">
            <span className="w-3 h-3 rounded-full bg-white" />
          </span>
          <span className="w-[3px] h-4 bg-[var(--rova-accent)]" />
        </div>
        <button
          type="button"
          onClick={() => openSearch('pickup')}
          className="absolute z-[1000] left-1/2 -translate-x-1/2 bottom-[calc(50%+88px)] max-w-[calc(100%-7rem)] rounded-full bg-white shadow-lg pl-4 pr-2.5 py-2 flex items-center gap-2 text-left cursor-pointer"
        >
          <span className="min-w-0">
            <span className="block text-xs text-[var(--rova-muted)]">{t('Départ', 'Pickup')}</span>
            <span className="block text-[15px] font-semibold truncate">
              {locating ? t('On vous localise…', 'Locating you…') : naming !== null ? t('On cherche l’adresse…', 'Finding the address…') : draft.pickup.address || t('Indiquez votre départ', 'Set your pickup')}
            </span>
            {!locating && naming === null && draft.pickup.address && draft.pickup.landmark && <span className="block text-xs text-[var(--rova-muted)] truncate">{draft.pickup.landmark}</span>}
          </span>
          <ChevronRight className="w-4 h-4 shrink-0" />
        </button>
        <button type="button" onClick={closeComposer} aria-label={t('Fermer', 'Close')} className="absolute top-[calc(var(--safe-top)+0.5rem)] left-3 z-[1000] w-11 h-11 rounded-full bg-white shadow-md flex items-center justify-center cursor-pointer">
          <X className="w-5 h-5" />
        </button>
        <button type="button" onClick={locate} aria-label={t('Utiliser ma position', 'Use my location')} className="absolute bottom-14 left-3 z-[1000] w-12 h-12 rounded-full bg-white shadow-md flex items-center justify-center cursor-pointer">
          {locating ? <Loader2 className="w-5 h-5 animate-spin" /> : <Crosshair className="w-5 h-5" />}
        </button>
      </div>

      <CollapsibleSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        head={
          <button
            type="button"
            onClick={() => openSearch('destination')}
            className="w-full min-h-[62px] rounded-full bg-[var(--rova-accent)] text-white px-5 flex items-center gap-3.5 font-display text-xl font-bold text-left cursor-pointer"
          >
            <Search className="w-6 h-6 shrink-0" />
            {t('Où allez-vous ?', 'Where to?')}
          </button>
        }
      >
        {refused && locationHelp}
        {note && <p role="status" className="pt-2 text-sm text-[var(--rova-muted)]">{note}</p>}
        <SuggestionList items={suggestions} onSelect={goTo} />
      </CollapsibleSheet>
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
            <div className="bg-[var(--rova-accent)] text-white px-4 pt-[calc(var(--safe-top)+0.5rem)] pb-5 mb-2 space-y-2.5">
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
              {options.map((place) => {
                return (
                  <button
                    key={place.id}
                    type="button"
                    onClick={() => void chooseOption(place)}
                    className="w-full min-h-[64px] py-2.5 flex items-center gap-3 text-left border-b border-[var(--rova-border)] cursor-pointer"
                  >
                    <MapPin className="w-5 h-5 shrink-0 text-[var(--rova-accent-text)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-semibold truncate">{place.title}</span>
                      {place.detail && (
                        <span className="block text-sm text-[var(--rova-muted)] truncate">{place.detail}</span>
                      )}
                    </span>
                    {place.km !== undefined && draft.pickup.address && (
                      <span className="shrink-0 text-sm text-[var(--rova-muted)] tabular-nums">{place.km < 1 ? `${Math.max(50, Math.round(place.km * 20) * 50)} m` : `${Math.round(place.km)} km`}</span>
                    )}
                  </button>
                );
              })}
              {text.length < 2 && field === 'destination' && <SuggestionList items={suggestions} onSelect={goTo} />}
              {text.length < 2 && field === 'pickup' && (
                <SuggestionList
                  items={suggestions.filter((place) => !stop?.address || distanceKm(place, stop) > 0.3)}
                  onSelect={(place) => choose({ address: place.address, lat: place.lat, lng: place.lng })}
                />
              )}
              {searching && options.length === 0 && <p role="status" className="py-4 text-sm text-[var(--rova-muted)]">{t('Recherche…', 'Searching…')}</p>}
              {searchFailed && <p role="alert" className="py-4 text-sm">{t('La recherche ne répond pas. Vérifiez votre connexion.', 'Search is not responding. Check your connection.')}</p>}
              {!searching && !searchFailed && text.length >= 3 && text !== chosen && options.length === 0 && (
                <p className="py-4 text-sm text-[var(--rova-muted)]">{t('Aucun lieu trouvé. Essayez le quartier ou un repère connu.', 'No place found. Try the area or a landmark.')}</p>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="relative isolate flex-1 min-h-[180px] overflow-hidden bg-[var(--rova-surface)]">
              <div aria-hidden="true" className="rova-status-veil" />
              <div className="absolute inset-x-0 top-0 bottom-6">
              <RovaMap center={[draft.pickup.lat, draft.pickup.lng]} markers={markers} me={me} routeCoordinates={route} heightClass="h-full" className="h-full !rounded-none !border-0" />
              </div>
              <button type="button" onClick={() => setPhase('map')} aria-label={t('Retour', 'Back')} className="absolute top-[calc(var(--safe-top)+0.5rem)] left-3 z-[1000] w-11 h-11 rounded-full bg-white shadow-md flex items-center justify-center cursor-pointer">
                <ArrowLeft className="w-5 h-5" />
              </button>
            </div>
            <div className="relative z-10 -mt-6 rounded-none bg-white px-4 pt-5 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-4 max-h-[calc(var(--app-h)-var(--safe-top)-11rem)] overflow-y-auto">
              <button type="button" onClick={() => openSearch('destination')} className="w-full text-left cursor-pointer space-y-2">
                {[naming !== null ? t('On cherche l’adresse…', 'Finding the address…') : draft.pickup.address || t('On vous localise…', 'Locating you…'), stop.address].map((address, i) => (
                  <span key={i} className="flex items-center gap-3 text-[15px] font-semibold">
                    <span aria-hidden="true" className={i === 0 ? 'w-3 h-3 rounded-full bg-[var(--rova-accent)] shrink-0' : 'w-3 h-3 rounded-none bg-[var(--rova-accent)] shrink-0'} />
                    <span className="truncate flex-1">{address}</span>
                    {i === 1 && <span className="text-xs text-[var(--rova-accent-text)] shrink-0">{t('Modifier', 'Edit')}</span>}
                  </span>
                ))}
              </button>

              <div aria-live="polite" className="rounded-none bg-[var(--rova-surface)] text-[var(--rova-ink)] p-5">
                {quote ? (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-display text-[52px] leading-none font-bold tracking-tight tabular-nums">{formatFare(quote.total)}</p>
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
                <button
                  type="button"
                  onClick={() => setDraft((p) => ({ ...p, paymentMethod: payment === 'cash' ? 'mobile_money' : 'cash' }))}
                  aria-label={t(`Payer à l’arrivée : ${pay.label}. Changer`, `Pay on arrival: ${pay.label}. Change`)}
                  className={option}
                >
                  <PayIcon className="w-5 h-5 shrink-0 text-[var(--rova-accent-text)]" />
                  <span className="min-w-0 flex-1"><span className="block text-xs text-[var(--rova-muted)]">{t('Paiement', 'Payment')}</span><span className="block font-semibold">{pay.label}</span></span>
                  <ChevronsUpDown className="w-4 h-4 shrink-0 text-[var(--rova-muted)]" />
                </button>
                <button
                  type="button"
                  onClick={() => setDraft((p) => (later ? { ...p, mode: 'single', timingType: 'instant', scheduledFor: '' } : { ...p, mode: 'scheduled', timingType: 'scheduled' }))}
                  aria-label={t(`Départ : ${later ? 'plus tard' : 'maintenant'}. Changer`, `Pickup: ${later ? 'later' : 'now'}. Change`)}
                  className={option}
                >
                  <CalendarClock className="w-5 h-5 shrink-0 text-[var(--rova-accent-text)]" />
                  <span className="min-w-0 flex-1"><span className="block text-xs text-[var(--rova-muted)]">{t('Départ', 'Pickup')}</span><span className="block font-semibold">{later ? t('Plus tard', 'Later') : t('Maintenant', 'Now')}</span></span>
                  <ChevronsUpDown className="w-4 h-4 shrink-0 text-[var(--rova-muted)]" />
                </button>
              </div>
              {later && (
                <label className="block text-sm font-semibold space-y-1.5">
                  <span>{t('Jour et heure', 'Date and time')}</span>
                  <input type="datetime-local" min={now} value={draft.scheduledFor} onChange={(e) => setDraft((p) => ({ ...p, scheduledFor: e.target.value }))} className="w-full min-h-[50px] rounded-full bg-[var(--rova-surface)] px-4 text-base" />
                </label>
              )}

              <button
                type="button"
                onClick={confirm}
                disabled={!quote || busy || (later && !draft.scheduledFor)}
                className="w-full min-h-[64px] rounded-full bg-[var(--rova-accent)] hover:bg-[var(--rova-accent-hover)] text-[var(--rova-on-accent)] font-display text-xl font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-default"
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
