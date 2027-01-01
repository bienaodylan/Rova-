import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Bell,
  Bookmark,
  CalendarClock,
  ChevronRight,
  CreditCard,
  HelpCircle,
  MapPin,
  RefreshCw,
  Search,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useRovaApp } from '../context/RovaAppContext';
import { TaxiIllustration } from '../components/TaxiIllustration';
import { VehicleIllustration } from '../components/VehicleIllustration';
import { useHideOnScroll } from '../hooks/useHideOnScroll';
import { RovaWordmark } from '../components/RovaSplashScreen';
import { BottomSheet } from '../components/BottomSheet';
import { PrimaryTab } from '../components/InterfaceExplorerBar';
import {
  getStatusLabel,
  getVehicleLabel,
  STATUS_META,
} from '../lib/logistics';

interface RovaHomeViewProps {
  onNavigateTab: (tab: PrimaryTab, accountSection?: string) => void;
}

const RIDE_OPTIONS = [
  { id: 'solo', title: 'Seul', subFr: 'La voiture pour vous', subEn: 'The car to yourself', riders: 1 },
  { id: 'shared', title: 'Partagé', subFr: 'Bientôt disponible', subEn: 'Coming soon', riders: 2 },
] as const;

export function RovaHomeView({ onNavigateTab }: RovaHomeViewProps) {
  const { firebaseUser, profile } = useAuth();
  const { lang, t, formatLocalMoney, region } = useLanguage();
  const {
    loadingData,
    deliveries,
    activeDeliveries,
    upcomingReservations,
    recipients,
    notifications,
    unreadNotifCount,
    openComposer,
    openShipmentDetail,
    openTrackSheet,
    openSupportSheet,
    repeatDelivery,
    markAllNotificationsRead,
    requestSignIn,
  } = useRovaApp();

  const [notifsOpen, setNotifsOpen] = useState(false);
  const { hidden: headerHidden, scrolled: headerScrolled } = useHideOnScroll();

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
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-0 sm:pt-7 pb-10 space-y-7">
      {/* ================================================================== */}
      {/* 1. IDENTITÉ ROVIA & ACCÈS COMPTE                                   */}
      {/* ================================================================== */}
      <header
        className={`sticky top-0 z-30 -mx-4 px-4 py-3 flex items-center justify-between gap-3 transition-transform duration-200 ease-out will-change-transform motion-reduce:transition-none sm:static sm:mx-0 sm:px-0 sm:py-0 sm:translate-y-0 sm:pointer-events-auto sm:bg-transparent sm:backdrop-blur-none sm:border-none ${
          headerHidden ? '-translate-y-full pointer-events-none' : 'translate-y-0'
        } ${
          headerScrolled
            ? 'bg-white/95 backdrop-blur-md border-b border-[var(--rova-border)]'
            : 'bg-white border-b border-transparent'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <RovaWordmark size="md" />
          <span className="hidden sm:inline-flex items-center gap-1 text-xs text-[var(--rova-muted)] truncate">
            <MapPin className="w-3.5 h-3.5 shrink-0 text-[var(--rova-muted)]" />
            <span className="truncate">{region.city}</span>
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openTrackSheet}
            aria-label={t('Suivre une course', 'Track a ride')}
            className="min-h-[42px] px-3.5 rounded-full bg-[var(--rova-surface)] hover:bg-[var(--rova-border)] text-xs font-medium text-[var(--rova-ink)] inline-flex items-center gap-1.5 transition-colors active:scale-[0.97] cursor-pointer whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5 text-[var(--rova-muted)]" />
            <span>{t('Suivre', 'Track')}</span>
          </button>

          {firebaseUser ? (
            <>
              <button
                type="button"
                onClick={openNotifs}
                aria-label={t('Notifications', 'Notifications')}
                className="relative min-w-[42px] min-h-[42px] rounded-full border border-[var(--rova-border)] hover:border-[var(--rova-ink)] bg-white flex items-center justify-center text-[var(--rova-ink)] transition-colors active:scale-[0.97] cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[var(--rova-accent)] text-[var(--rova-on-accent)] font-mono text-[9px] font-bold flex items-center justify-center tabular-nums ring-2 ring-white">
                    {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('account')}
                aria-label={t('Mon compte', 'My account')}
                className="min-w-[42px] min-h-[42px] rounded-full bg-[var(--rova-ink)] text-white font-display text-xs font-bold flex items-center justify-center hover:bg-[var(--rova-ink-hover)] transition-colors active:scale-[0.97] cursor-pointer"
              >
                {firstName ? firstName.charAt(0).toUpperCase() : <User className="w-4 h-4" />}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void requestSignIn()}
              className="min-h-[42px] px-4 rounded-full bg-[var(--rova-ink)] text-white text-xs font-semibold hover:bg-[var(--rova-ink-hover)] transition-colors active:scale-[0.97] cursor-pointer whitespace-nowrap"
            >
              {t('Se connecter', 'Sign in')}
            </button>
          )}
        </div>
      </header>

      {/* ================================================================== */}
      {/* 2 & 3. ACCUEIL DISCRET + TITRE ACTION + BARRE « OÙ LIVRER ? »      */}
      {/* ================================================================== */}
      <section aria-label={t('Commander une course', 'Book a ride')} className="space-y-4">
        <div className="rounded-[28px] bg-[var(--rova-ink)] text-white p-5 sm:p-7 space-y-5">
          <div className="space-y-2">
            <p className="text-xs font-medium text-white/75 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[var(--rova-accent)]" />
              {region.city}
              {firstName ? ` · ${t('Bonjour', 'Hello')} ${firstName}` : ''}
            </p>
            <h1 className="font-display text-[32px] leading-[1.08] sm:text-[42px] font-bold tracking-tight">
              {t('On vous emmène où ?', 'Where to?')}
            </h1>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.985 }}
            onClick={() => openComposer('single')}
            className="group w-full min-h-[60px] pl-5 pr-2.5 rounded-full bg-white text-[var(--rova-ink)] flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <span className="font-display text-base font-bold truncate">
              {t('Votre destination', 'Your destination')}
            </span>
            <span className="w-11 h-11 rounded-full bg-[var(--rova-accent)] text-[var(--rova-on-accent)] flex items-center justify-center shrink-0 group-hover:bg-[var(--rova-accent-hover)] transition-colors">
              <ArrowRight className="w-5 h-5" />
            </span>
          </motion.button>
          <p className="text-[13px] leading-snug text-white/85">
            {t('Prix annoncé avant de monter. Il ne dépasse jamais le maximum.', 'Price shown before you ride. Never above the maximum.')}
          </p>
        </div>

        {/* Quick Saved Destinations Strip (1-tap launch to map booking) */}
        {recipients.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-0.5">
            {recipients.slice(0, 5).map((rec) => (
              <button
                key={rec.id}
                type="button"
                onClick={() => openComposer('single', rec)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-full border border-[var(--rova-border)] bg-white hover:border-[var(--rova-ink)] text-xs font-medium text-[var(--rova-ink)] whitespace-nowrap shrink-0 transition-colors active:scale-[0.97] cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5 text-[var(--rova-accent-text)] shrink-0" />
                <span className="max-w-[140px] truncate">{rec.name}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* ================================================================== */}
      {/* 4. SERVICES PRINCIPAUX — ILLUSTRATED 1-CLICK SERVICE CARDS         */}
      {/* ================================================================== */}
      <section aria-label={t('Votre course', 'Your ride')} className="space-y-3.5">
        <h2 className="font-display text-base sm:text-lg font-bold text-[var(--rova-ink)]">
          {t('Votre course', 'Your ride')}
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          {RIDE_OPTIONS.map((ride) => (
            <motion.button
              key={ride.id}
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={ride.id === 'shared'}
              onClick={() => openComposer('single')}
              className="rounded-[26px] bg-[var(--rova-surface)] hover:bg-[var(--rova-surface-2)] p-4 text-left transition-colors cursor-pointer disabled:cursor-default disabled:hover:bg-[var(--rova-surface)]"
            >
              <TaxiIllustration riders={ride.riders} className="w-full h-auto" />
              <p className="mt-3 font-display text-[17px] font-bold text-[var(--rova-ink)]">{ride.title}</p>
              <p className="text-xs text-[var(--rova-muted)] mt-0.5">
                {lang === 'fr' ? ride.subFr : ride.subEn}
              </p>
            </motion.button>
          ))}
        </div>
      </section>

      {/* ================================================================== */}
      {/* 5. ACTION DE PLANIFICATION SIMPLIFIÉE                              */}
      {/* ================================================================== */}
      <section aria-label={t('Planification', 'Scheduling')}>
        <motion.button
          type="button"
          whileTap={{ scale: 0.985 }}
          onClick={() => openComposer('scheduled')}
          className="group w-full rounded-[26px] border border-[var(--rova-border)] hover:border-[var(--rova-ink)]/40 bg-white px-5 py-4 text-left flex items-center justify-between gap-4 transition-colors cursor-pointer min-h-[76px]"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-[var(--rova-surface)] text-[var(--rova-ink)] flex items-center justify-center shrink-0">
              <CalendarClock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-sm sm:text-base font-bold text-[var(--rova-ink)] truncate">
                {t('Réserver à l’avance', 'Book ahead')}
              </p>
              <p className="text-xs text-[var(--rova-muted)] truncate mt-0.5">
                {t(
                  'Aéroport, rendez-vous',
                  'Airport, appointments, early mornings'
                )}
              </p>
            </div>
          </div>
          <span className="px-3.5 py-2 rounded-full bg-[var(--rova-surface)] group-hover:bg-[var(--rova-ink)] group-hover:text-white text-xs font-semibold text-[var(--rova-ink)] transition-colors shrink-0 inline-flex items-center gap-1 whitespace-nowrap">
            <span>{t('Réserver', 'Book')}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </motion.button>
      </section>

      {/* ================================================================== */}
      {/* 6. EXPÉDITIONS EN COURS & ACTIVITÉS RÉCENTES                       */}
      {/* ================================================================== */}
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
                  onClick={() => onNavigateTab('shipments')}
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
                          {formatLocalMoney(del.quotedPrice, del.currency)}
                        </span>
                        <span className="px-4 py-2 rounded-full bg-[var(--rova-ink)] text-white text-xs font-semibold whitespace-nowrap">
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
                  onClick={() => onNavigateTab('shipments')}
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
                      {formatLocalMoney(res.quotedPrice, res.currency)}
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
                  onClick={() => onNavigateTab('activity')}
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
                            {formatLocalMoney(del.quotedPrice, del.currency)}
                          </span>
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void repeatDelivery(del)}
                      className="min-h-[36px] px-3.5 rounded-full bg-[var(--rova-surface)] hover:bg-[var(--rova-ink)] hover:text-white text-xs font-semibold text-[var(--rova-ink)] inline-flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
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

      {/* ================================================================== */}
      {/* 7. AUTRES FONCTIONNALITÉS SECONDAIRES                              */}
      {/* ================================================================== */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-medium text-[var(--rova-muted)]">
          {t('Accès direct', 'Quick access')}
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            {
              label: t('Suivre un code', 'Track code'),
              icon: Search,
              onClick: () => openTrackSheet(),
            },
            {
              label: t('Adresses', 'Addresses'),
              icon: Bookmark,
              onClick: () => onNavigateTab('account', 'addresses'),
            },
            {
              label: t('Paiements', 'Payments'),
              icon: CreditCard,
              onClick: () => onNavigateTab('account', 'payments'),
            },
            {
              label: t('Assistance', 'Support'),
              icon: HelpCircle,
              onClick: () => openSupportSheet(),
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={item.onClick}
                className="min-h-[48px] px-4 py-3 rounded-2xl bg-[var(--rova-surface)]/80 hover:bg-[var(--rova-surface-2)] text-left flex items-center justify-between gap-2 transition-colors active:scale-[0.98] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 text-[var(--rova-ink)] shrink-0" />
                  <span className="text-xs font-semibold text-[var(--rova-ink)] truncate">
                    {item.label}
                  </span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--rova-muted)] shrink-0" />
              </button>
            );
          })}
        </div>
      </section>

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
