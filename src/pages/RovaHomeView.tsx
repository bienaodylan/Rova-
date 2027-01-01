import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Bell,
  ChevronRight,
  PlaneLanding,
  Search,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useRovaApp } from '../context/RovaAppContext';
import berline from '../assets/cars/berline.webp';
import { locationState, recentFix, trackPosition } from '../lib/geolocation';
import { Point } from '../lib/suggestions';
import { loadLastPickup } from '../lib/recentPlaces';
import { useSuggestions } from '../hooks/useSuggestions';
import { SuggestionList } from '../components/SuggestionList';
import { CleanCarCard } from '../components/CleanCarCard';
import { AIRPORT } from '../lib/airport';
import { RovaWordmark } from '../components/RovaSplashScreen';
import { BottomSheet } from '../components/BottomSheet';
import { PrimaryTab } from '../components/InterfaceExplorerBar';
import { getStatusLabel } from '../lib/logistics';

const ROW_PX = 64;

interface RovaHomeViewProps {
  onNavigateTab: (tab: PrimaryTab, accountSection?: string) => void;
}

export function RovaHomeView({ onNavigateTab }: RovaHomeViewProps) {
  const { firebaseUser, profile } = useAuth();
  const { lang, t } = useLanguage();
  const {
    loadingData,
    activeDeliveries,
    notifications,
    unreadNotifCount,
    openComposer,
    openShipmentDetail,
    markAllNotificationsRead,
    requestSignIn,
  } = useRovaApp();

  const [notifsOpen, setNotifsOpen] = useState(false);
  const [from, setFrom] = useState<Point>(() => recentFix() ?? loadLastPickup() ?? { lat: 5.3594, lng: -3.9897 });
  // Position déjà autorisée : on la prépare, la carte s'ouvrira au bon endroit. Sinon, rien n'est demandé ici.
  useEffect(() => {
    let stop = () => {};
    let gone = false;
    void locationState().then((state) => {
      if (gone || state !== 'granted' || recentFix()) return;
      stop = trackPosition({ onFix: () => {}, onDone: (fix) => setFrom({ lat: fix.lat, lng: fix.lng }), onError: () => {} });
    });
    return () => {
      gone = true;
      stop();
    };
  }, []);
  const suggestions = useSuggestions(from, true, 6);

  const firstName = useMemo(() => {
    const raw = profile?.displayName || firebaseUser?.displayName || '';
    return raw.trim().split(' ')[0] || '';
  }, [profile?.displayName, firebaseUser?.displayName]);

  const current = loadingData ? undefined : activeDeliveries[0];

  // Nombre de lieux entiers que l'écran peut montrer.
  const listRef = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(3);
  useEffect(() => {
    const box = listRef.current;
    if (!box) return;
    const fit = () => setRows(Math.floor((box.clientHeight + 2) / ROW_PX));
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    fit();
    return () => observer.disconnect();
  }, []);

  // Pas de rebond ni de défilement derrière l'accueil.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('rova-fixed-page');
    window.scrollTo(0, 0);
    return () => root.classList.remove('rova-fixed-page');
  }, []);

  const openNotifs = () => {
    setNotifsOpen(true);
    void markAllNotificationsRead();
  };

  return (
    <div className="rova-screen overflow-hidden flex flex-col">
      {/* Aplat vert : logo, question, destination */}
      <section aria-label={t('Commander une course', 'Book a ride')} className="shrink-0 bg-[var(--rova-accent)] text-white overflow-hidden">
        <div className="max-w-5xl mx-auto px-5 sm:px-8 pt-[calc(var(--safe-top)+0.75rem)]">
          <header className="flex items-center justify-between gap-3 min-h-[48px]">
            <RovaWordmark size="lg" inverse />
            {firebaseUser ? (
              <div className="flex items-center gap-2">
                <button type="button" onClick={openNotifs} aria-label={t('Notifications', 'Notifications')} className="relative w-11 h-11 rounded-full bg-white/12 flex items-center justify-center cursor-pointer">
                  <Bell className="w-5 h-5" />
                  {unreadNotifCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-[var(--rova-ink)] text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                    </span>
                  )}
                </button>
                <button type="button" onClick={() => onNavigateTab('account')} aria-label={t('Mon compte', 'My account')} className="w-11 h-11 rounded-full bg-white text-[var(--rova-ink)] font-display text-sm font-bold flex items-center justify-center cursor-pointer">
                  {firstName ? firstName.charAt(0).toUpperCase() : <User className="w-5 h-5" />}
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => void requestSignIn()} className="min-h-[44px] px-4 rounded-full bg-white/12 text-sm font-semibold whitespace-nowrap cursor-pointer">
                {t('Se connecter', 'Sign in')}
              </button>
            )}
          </header>

          <h1 className="mt-[clamp(0.75rem,2.8dvh,1.5rem)] font-display text-[clamp(36px,5.6dvh,48px)] leading-[1] font-extrabold tracking-[-0.03em] max-w-[9ch]">
            {t('On vous emmène où ?', 'Where to?')}
          </h1>

          <motion.button
            type="button"
            whileTap={{ scale: 0.985 }}
            onClick={() => openComposer('single')}
            className="mt-[clamp(0.9rem,2.8dvh,1.5rem)] w-full sm:max-w-xl min-h-[66px] pl-5 pr-3 rounded-[22px] bg-white text-[var(--rova-ink)] flex items-center gap-3.5 text-left cursor-pointer"
          >
            <Search className="w-6 h-6 shrink-0" />
            <span className="font-display text-lg font-bold flex-1 truncate">{t('Votre destination', 'Your destination')}</span>
            <span className="w-12 h-12 rounded-2xl bg-[var(--rova-accent)] text-white flex items-center justify-center shrink-0">
              <ArrowRight className="w-5 h-5" />
            </span>
          </motion.button>

          {/* La voiture prend la place qui reste, et s'efface sur les petits écrans. */}
          <div className="mt-2 h-5 [@media(min-height:720px)]:h-[clamp(90px,calc(100dvh-640px-var(--safe-top)-var(--safe-bottom)),138px)] flex justify-end">
            <img src={berline} alt="" width={720} height={342} className="hidden [@media(min-height:720px)]:block h-full w-auto max-w-none -mr-6 object-contain object-bottom" />
          </div>
        </div>
      </section>

      <div className="flex-1 min-h-0 w-full max-w-5xl mx-auto px-5 sm:px-8 pt-3 pb-[calc(4.75rem+var(--nav-bottom))] flex flex-col gap-2">
        <div className="shrink-0 empty:hidden">
          <CleanCarCard />
        </div>

        {current && (
          <button type="button" onClick={() => openShipmentDetail(current.id)} className="shrink-0 w-full min-h-[68px] rounded-[20px] bg-[var(--rova-accent-soft)] pl-4 pr-3 flex items-center gap-3 text-left cursor-pointer">
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-[var(--rova-muted)]">{getStatusLabel(current.status, lang)}</span>
              <span className="block font-bold truncate">{current.primaryDestinationLabel || t('Course en cours', 'Ride in progress')}</span>
            </span>
            <span className="shrink-0 rounded-full bg-[var(--rova-accent)] text-white px-4 min-h-[40px] inline-flex items-center text-sm font-bold">{t('Suivre', 'Track')}</span>
          </button>
        )}

        {/* Seulement les lieux qui tiennent à l'écran : l'accueil ne défile pas. */}
        <div ref={listRef} className="flex-1 min-h-0 overflow-hidden">
          <SuggestionList
            items={suggestions.slice(0, rows)}
            onSelect={(place) => openComposer('single', { id: place.id, ownerId: '', phone: '', name: place.title, address: place.address, lat: place.lat, lng: place.lng })}
          />
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.985 }}
          onClick={() => openComposer('scheduled', undefined, AIRPORT)}
          className="shrink-0 w-full min-h-[68px] rounded-[20px] bg-[var(--rova-accent-soft)] px-4 flex items-center gap-3.5 text-left cursor-pointer"
        >
          <PlaneLanding className="w-6 h-6 shrink-0 text-[var(--rova-accent-text)]" />
          <span className="flex-1 min-w-0">
            <span className="block font-display text-[17px] leading-tight font-bold">{t('Vous atterrissez ?', 'Landing soon?')}</span>
            <span className="block mt-0.5 text-sm text-[var(--rova-muted)] truncate">{t('On vient vous chercher à l’aéroport', 'We pick you up at the airport')}</span>
          </span>
          <ChevronRight className="w-5 h-5 shrink-0" />
        </motion.button>
      </div>

      {/* Notifications Bottom Sheet */}
      <BottomSheet
        open={notifsOpen}
        onClose={() => setNotifsOpen(false)}
        size="sm"
        title={t('Notifications', 'Notifications')}
      >
        {notifications.length === 0 ? (
          <div className="py-10 text-center space-y-1">
            <p className="text-sm font-semibold text-[var(--rova-ink)]">
              {t('Aucune notification', 'No notifications yet')}
            </p>
            <p className="text-xs text-[var(--rova-muted)]">
              {t(
                'Les nouvelles de vos courses apparaîtront ici.',
                'Live updates on your shipments will appear here.'
              )}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--rova-border)]">
            {notifications.slice(0, 20).map((n) => (
              <div
                key={n.id}
                onClick={() => {
                  if (n.deliveryId) {
                    setNotifsOpen(false);
                    openShipmentDetail(n.deliveryId);
                  }
                }}
                className={`py-3.5 space-y-0.5 ${
                  n.deliveryId ? 'cursor-pointer hover:bg-[var(--rova-surface)]/60 -mx-2 px-3 rounded-2xl' : ''
                }`}
              >
                <p className="text-sm font-semibold text-[var(--rova-ink)] flex items-center gap-2">
                  {!n.read && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--rova-accent)] shrink-0" aria-hidden="true" />
                  )}
                  <span>{n.title}</span>
                </p>
                <p className="text-xs text-[var(--rova-muted)]">{n.message}</p>
              </div>
            ))}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
