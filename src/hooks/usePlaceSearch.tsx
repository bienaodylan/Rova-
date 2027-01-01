import React, { useEffect, useRef, useState } from 'react';
import { APIProvider, useMapsLibrary } from '@vis.gl/react-google-maps';
import { useLanguage } from '../context/LanguageContext';
import { GOOGLE_MAPS_LIBRARIES, useMapsRuntime } from '../context/MapsContext';
import { useRovaApp } from '../context/RovaAppContext';
import { markGoogleMapsAuthFailed } from '../lib/mapsConfig';
import { tidyName } from '../lib/placeNames';
import { loadVisits } from '../lib/recentPlaces';
import { distanceKm, matchKnown, Point } from '../lib/suggestions';
import { GeoPlace } from '../types/rova';

/** Un lieu proposé : adresse complète, ou suggestion Google dont la position se lit au choix. */
export interface PlaceOption {
  id: string;
  title: string;
  detail: string;
  km?: number;
  lat?: number;
  lng?: number;
  prediction?: google.maps.places.PlacePrediction;
}

function GooglePlacesBridge({ onReady }: { onReady: (lib: google.maps.PlacesLibrary) => void }) {
  const places = useMapsLibrary('places');
  useEffect(() => {
    if (places) onReady(places);
  }, [places, onReady]);
  return null;
}

interface PlaceSearch {
  active: boolean;
  text: string;
  /** Adresse déjà choisie : la retrouver dans le champ ne relance pas la recherche. */
  chosen: string;
  near: Point;
}

/** Recherche de lieux : repères connus tout de suite, puis Google, puis le serveur en secours. */
export function usePlaceSearch({ active, text, chosen, near }: PlaceSearch) {
  const { lang } = useLanguage();
  const { recipients } = useRovaApp();
  const { googleMapsAvailable, browserApiKey } = useMapsRuntime();
  const [places, setPlaces] = useState<google.maps.PlacesLibrary | null>(null);
  const [results, setResults] = useState<PlaceOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const sessionToken = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const wanted = active && text.length >= 2 && text !== chosen;

  useEffect(() => {
    setSearchFailed(false);
    if (!wanted) {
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
              locationBias: { center: { lat: near.lat, lng: near.lng }, radius: 20000 },
              origin: { lat: near.lat, lng: near.lng },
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
        const params = new URLSearchParams({ q: text, countrycodes: 'ci', lat: String(near.lat), lng: String(near.lng) });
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
              km: distanceKm(near, p),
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
  }, [wanted, text, near.lat, near.lng, places, googleMapsAvailable, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  const instant: PlaceOption[] = wanted
    ? matchKnown(text, { visits: loadVisits(), saved: recipients }).map((p) => ({ id: `k:${p.lat},${p.lng}`, ...p, km: distanceKm(near, p) }))
    : [];
  const sameName = (a: string, b: string) => a.localeCompare(b, 'fr', { sensitivity: 'base' }) === 0;
  const options = [...instant, ...results.filter((place) => !instant.some((known) => sameName(known.title, place.title)))].slice(0, 7);

  /** Position du lieu choisi, ou null si Google ne la donne pas. */
  const resolve = async (option: PlaceOption): Promise<Point | null> => {
    let { lat, lng } = option;
    if (option.prediction) {
      try {
        const place = option.prediction.toPlace();
        await place.fetchFields({ fields: ['location'] });
        lat = place.location?.lat();
        lng = place.location?.lng();
      } catch {
        // Rendu comme « position inconnue ».
      }
      sessionToken.current = null;
    }
    return typeof lat === 'number' && typeof lng === 'number' ? { lat, lng } : null;
  };

  const mapsLoader =
    googleMapsAvailable && browserApiKey ? (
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
    ) : null;

  return { options, searching, searchFailed, resolve, places, mapsLoader };
}
