import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Bell,
  CalendarClock,
  ChevronRight,
  RefreshCw,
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
import { VehicleIllustration } from '../components/VehicleIllustration';
import { RovaWordmark } from '../components/RovaSplashScreen';
import { BottomSheet } from '../components/BottomSheet';
import { PrimaryTab } from '../components/InterfaceExplorerBar';
import {
  formatFare,
  getStatusLabel,
  getVehicleLabel,
  STATUS_META,
} from '../lib/logistics';

interface RovaHomeViewProps {
  onNavigateTab: (tab: PrimaryTab, accountSection?: string) => void;
}

export function RovaHomeView({ onNavigateTab }: RovaHomeViewProps) {
  const { firebaseUser, profile } = useAuth();
  const { lang, t } = useLanguage();
  const {
    loadingData,
    deliveries,
    activeDeliveries,
    upcomingReservations,
    notifications,
    unreadNotifCount,
    openComposer,
    openShipmentDetail,
    repeatDelivery,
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
  const suggestions = useSuggestions(from, true, 4);

  const firstName = useMemo(() => {
    const raw = profile?.displayName || firebaseUser?.displayName || '';
    return raw.trim().split(' ')[0] || '';
  }, [profile?.displayName, firebaseUser?.displayName]);

  const recentCompleted = useMemo(
    () => deliveries.filter((d) => d.status === 'delivered').slice(0, 3),
    [deliveries]
  );

  const openNotifs = () => {
    setNotifsOpen(true);
    void markAllNotificationsRead();
  };

  return (
    <div className="pb-10">
      {/* Aplat vert : logo, question, destination */}
      <section aria-label={t('Commander une course', 'Book a ride')} className="bg-[var(--rova-accent)] text-white overflow-hidden">
        <div className="max-w-5xl mx-auto px-5 sm:px-8 pt-[max(1rem,env(safe-area-inset-top))]">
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

          <h1 className="mt-6 font-display text-[46px] sm:text-[64px] leading-[1] font-extrabold tracking-[-0.03em] max-w-[9ch]">
            {t('On vous emmène où ?', 'Where to?')}
          </h1>

          <motion.button
            type="button"
            whileTap={{ scale: 0.985 }}
            onClick={() => openComposer('single')}
            className="mt-6 w-full sm:max-w-xl min-h-[68px] pl-5 pr-3 rounded-[22px] bg-white text-[var(--rova-ink)] flex items-center gap-3.5 text-left cursor-pointer"
          >
            <Search className="w-6 h-6 shrink-0" />
            <span className="font-display text-lg font-bold flex-1 truncate">{t('Votre destination', 'Your destination')}</span>
            <span className="w-12 h-12 rounded-2xl bg-[var(--rova-accent)] text-white flex items-center justify-center shrink-0">
              <ArrowRight className="w-5 h-5" />
            </span>
          </motion.button>

          <div className="mt-2 flex justify-end">
            <img src={berline} alt="" width={720} height={342} className="w-[78%] max-w-[380px] h-auto -mr-10 -mb-2 shrink-0" />
          </div>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-5 sm:px-8 pt-5 space-y-8">
        <CleanCarCard />
      {(loadingData || activeDeliveries.length > 0 || upcomingReservations.length > 0 || recentCompleted.length > 0) && (
        <section className="space-y-4">
          {loadingData && (
            <div className="rounded-3xl border border-[var(--rova-border)] bg-white p-5 space-y-3 animate-pulse">
              <div className="h-4 w-36 bg-[var(--rova-surface)] rounded-full" />
              <div className="h-3.5 w-64 bg-[var(--rova-surface)] rounded-full" />
            </div>
          )}

          {/* Active Live Deliveries */}
          {!loadingData && activeDeliveries.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2">
                  <h2 className="font-display text-base font-bold text-[var(--rova-ink)]">
                    {t('Courses en cours', 'Active rides')}
                  </h2>
                  <span className="font-mono text-xs font-semibold text-[var(--rova-muted)] tabular-nums">
                    {activeDeliveries.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab('rides')}
                  className="text-xs font-medium text-[var(--rova-muted)] hover:text-[var(--rova-ink)] inline-flex items-center gap-0.5 cursor-pointer py-1"
                >
                  <span>{t('Tout voir', 'View all')}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="rounded-3xl border border-[var(--rova-border)] bg-white overflow-hidden divide-y divide-[var(--rova-border)]">
                {activeDeliveries.slice(0, 3).map((del) => {
                  const hasLiveGps =
                    typeof del.driverLat === 'number' && typeof del.driverLng === 'number';
                  return (
                    <button
                      key={del.id}
                      type="button"
                      onClick={() => openShipmentDetail(del.id)}
                      className="w-full py-4 px-4 sm:px-5 hover:bg-[var(--rova-surface)]/60 transition-colors cursor-pointer flex items-center justify-between gap-3.5 text-left"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[var(--rova-surface)] flex items-center justify-center shrink-0 mt-0.5">
                          <VehicleIllustration
                            category={del.vehicleCategory}
                            className="w-8 h-6 text-[var(--rova-ink)]"
                          />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 text-xs text-[var(--rova-muted)] flex-wrap">
                            <span className="font-mono font-semibold text-[var(--rova-ink)]">
                              {del.reference}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`font-medium inline-flex items-center gap-1.5 ${
                                STATUS_META[del.status]?.text || 'text-[var(--rova-ink)]'
                              }`}
                            >
                              {hasLiveGps && (
                                <span
                                  className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0"
                                  aria-label={t('GPS actif', 'Live GPS')}
                                />
                              )}
                              {getStatusLabel(del.status, lang)}
                            </span>
                          </div>
                          <p className="text-sm font-medium text-[var(--rova-ink)] truncate">
                            {del.pickupAddress} →{' '}
                            {del.primaryDestinationLabel || t('Destination', 'Destination')}
                          </p>
                          <p className="text-xs text-[var(--rova-muted)]">
                            {getVehicleLabel(del.vehicleCategory, lang)}
                            {del.isMultiStop ? ` · ${del.stopCount} ${t('arrêts', 'stops')}` : ''}
                            {del.estimatedDurationMin > 0 && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="font-mono tabular-nums">
                                  ~{del.estimatedDurationMin} min
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="hidden sm:inline font-mono text-xs font-semibold text-[var(--rova-ink)] tabular-nums">
                          {formatFare(del.quotedPrice)}
                        </span>
                        <span className="px-4 py-2 rounded-full bg-[var(--rova-accent)] text-white text-xs font-semibold whitespace-nowrap">
                          {t('Suivre', 'Track')}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Upcoming Scheduled Deliveries */}
          {!loadingData && upcomingReservations.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2">
                  <h2 className="font-display text-base font-bold text-[var(--rova-ink)]">
                    {t('Courses réservées', 'Booked rides')}
                  </h2>
                  <span className="font-mono text-xs font-semibold text-[var(--rova-muted)] tabular-nums">
                    {upcomingReservations.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab('rides')}
                  className="text-xs font-medium text-[var(--rova-muted)] hover:text-[var(--rova-ink)] inline-flex items-center gap-0.5 cursor-pointer py-1"
                >
                  <span>{t('Gérer', 'Manage')}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="rounded-3xl border border-[var(--rova-border)] bg-white overflow-hidden divide-y divide-[var(--rova-border)]">
                {upcomingReservations.slice(0, 2).map((res) => (
                  <div key={res.id} className="px-4 sm:px-5 py-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[var(--rova-surface)] flex items-center justify-center shrink-0">
                        <CalendarClock className="w-4 h-4 text-[var(--rova-ink)]" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--rova-ink)] truncate">
                          {getVehicleLabel(res.vehicleCategory, lang)} · {res.reservationDate}
                        </p>
                        <p className="text-xs text-[var(--rova-muted)] truncate mt-0.5">
                          {res.startTime}–{res.endTime} · {res.pickupAddress}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-xs font-semibold text-[var(--rova-ink)] tabular-nums shrink-0">
                      {formatFare(res.quotedPrice)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recent Completed Deliveries (shown when no active deliveries are in progress) */}
          {!loadingData && activeDeliveries.length === 0 && recentCompleted.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-display text-base font-bold text-[var(--rova-ink)]">
                  {t('Trajets récents', 'Recent rides')}
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigateTab('rides')}
                  className="text-xs font-medium text-[var(--rova-muted)] hover:text-[var(--rova-ink)] inline-flex items-center gap-0.5 cursor-pointer py-1"
                >
                  <span>{t('Historique', 'History')}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="rounded-3xl border border-[var(--rova-border)] bg-white overflow-hidden divide-y divide-[var(--rova-border)]">
                {recentCompleted.map((del) => (
                  <div
                    key={del.id}
                    className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => openShipmentDetail(del.id)}
                      className="flex items-center gap-3 min-w-0 text-left flex-1 cursor-pointer"
                    >
                      <div className="w-10 h-10 rounded-xl bg-[var(--rova-surface)] flex items-center justify-center shrink-0">
                        <VehicleIllustration
                          category={del.vehicleCategory}
                          className="w-8 h-6 text-[var(--rova-ink)]"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--rova-ink)] truncate">
                          {del.primaryDestinationLabel || del.pickupAddress}
                        </p>
                        <p className="text-xs text-[var(--rova-muted)] truncate mt-0.5">
                          {getVehicleLabel(del.vehicleCategory, lang)} ·{' '}
                          <span className="font-mono tabular-nums">
                            {formatFare(del.quotedPrice)}
                          </span>
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void repeatDelivery(del)}
                      className="min-h-[36px] px-3.5 rounded-full bg-[var(--rova-surface)] hover:bg-[var(--rova-accent)] hover:text-white text-xs font-semibold text-[var(--rova-ink)] inline-flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{t('Refaire', 'Repeat')}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

        <SuggestionList
          items={suggestions}
          onSelect={(place) => openComposer('single', { id: place.id, ownerId: '', phone: '', name: place.title, address: place.address, lat: place.lat, lng: place.lng })}
        />

        <section aria-label={t('Nos prix', 'Our prices')}>
          <h2 className="font-display text-[26px] leading-tight font-extrabold tracking-tight">{t('Le petit prix, toujours.', 'Always the low price.')}</h2>
          <dl className="mt-4 grid grid-cols-2 gap-x-5">
            <div className="border-t-2 border-[var(--rova-accent)] pt-3">
              <dd className="font-display text-[34px] leading-none font-extrabold tracking-tight tabular-nums">650 F</dd>
              <dt className="mt-1.5 text-sm text-[var(--rova-muted)]">{t('au départ', 'to start')}</dt>
            </div>
            <div className="border-t-2 border-[var(--rova-accent)] pt-3">
              <dd className="font-display text-[34px] leading-none font-extrabold tracking-tight tabular-nums">140 F</dd>
              <dt className="mt-1.5 text-sm text-[var(--rova-muted)]">{t('par kilomètre', 'per kilometre')}</dt>
            </div>
          </dl>
          <p className="mt-4 text-[15px] leading-relaxed">
            {t('Une voiture propre et contrôlée. Le prix maximum est annoncé avant de monter.', 'A clean, checked car. The maximum price is shown before you ride.')}
          </p>
        </section>

        <motion.button
          type="button"
          whileTap={{ scale: 0.985 }}
          onClick={() => openComposer('scheduled')}
          className="w-full min-h-[84px] rounded-[24px] bg-[var(--rova-accent-soft)] px-5 flex items-center gap-4 text-left cursor-pointer"
        >
          <CalendarClock className="w-7 h-7 shrink-0 text-[var(--rova-accent-text)]" />
          <span className="flex-1 min-w-0">
            <span className="block font-display text-lg font-bold">{t('Réserver à l’avance', 'Book ahead')}</span>
            <span className="block text-sm text-[var(--rova-muted)]">{t('Aéroport, rendez-vous', 'Airport, appointments')}</span>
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
