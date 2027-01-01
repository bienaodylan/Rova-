import React, { useState } from 'react';
import { CalendarClock, ChevronRight, RefreshCw } from 'lucide-react';
import { TaxiIllustration } from '../components/TaxiIllustration';
import { deliveryVehicle, isDelivery } from '../lib/delivery';
import { useLanguage } from '../context/LanguageContext';
import { useRovaApp } from '../context/RovaAppContext';
import berline from '../assets/cars/berline.webp';
import { formatFare, getStatusLabel } from '../lib/logistics';
import { DeliveryRecord } from '../types/rova';

const PAST = ['delivered', 'failed', 'cancelled'];

/** Courses et livraisons du client : en cours et réservées d'un côté, passées de l'autre. */
export function RidesView() {
  const { lang, t } = useLanguage();
  const { loadingData, deliveries, openComposer, openShipmentDetail, repeatDelivery } = useRovaApp();
  const current = deliveries.filter((d) => !PAST.includes(d.status));
  const past = deliveries.filter((d) => PAST.includes(d.status));
  const [tab, setTab] = useState<'current' | 'past'>('current');
  const rides = tab === 'current' ? current : past;
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';

  const when = (ride: DeliveryRecord) => {
    const date = ride.scheduledFor ? new Date(ride.scheduledFor) : ride.createdAt?.toDate?.();
    return date && !Number.isNaN(date.getTime())
      ? date.toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
      : '';
  };

  return (
    <div className="pb-10">
      <header className="bg-[var(--rova-accent)] text-white">
        <div className="max-w-2xl mx-auto px-5 pt-[calc(var(--safe-top)+1.5rem)] pb-5">
      <h1 className="font-display text-[40px] leading-none font-extrabold tracking-[-0.03em]">{t('Votre activité', 'Your activity')}</h1>

      <div role="tablist" className="mt-6 grid grid-cols-2 gap-1 rounded-full bg-white/12 p-1">
        {(['current', 'past'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`min-h-[44px] rounded-full text-sm font-semibold transition-colors cursor-pointer ${
              tab === id ? 'bg-white text-[var(--rova-ink)]' : 'text-white'
            }`}
          >
            {id === 'current' ? t('En cours', 'Current') : t('Passées', 'Past')}
          </button>
        ))}
      </div>
        </div>
      </header>

      <div className="max-w-2xl mx-auto px-5 pt-6">
      {loadingData ? (
        <p role="status" className="py-16 text-center text-sm text-[var(--rova-muted)]">{t('Chargement…', 'Loading…')}</p>
      ) : rides.length === 0 ? (
        <div className="rounded-none bg-[var(--rova-surface)] px-6 pt-8 pb-7 text-center">
          <TaxiIllustration className="w-44 h-auto mx-auto" />
          <p className="mt-5 font-display text-lg font-bold">
            {tab === 'current' ? t('Rien en cours', 'Nothing in progress') : t('Rien pour le moment', 'Nothing yet')}
          </p>
          <button
            type="button"
            onClick={() => openComposer('single')}
            className="block mx-auto mt-4 min-h-[50px] px-7 rounded-full bg-[var(--rova-accent)] hover:bg-[var(--rova-accent-hover)] text-[var(--rova-on-accent)] text-sm font-bold transition-colors cursor-pointer"
          >
            {t('Commander une course', 'Order a ride')}
          </button>
          <button
            type="button"
            onClick={() => openComposer('single', undefined, undefined, 'motorcycle')}
            className="block mx-auto mt-2 min-h-[50px] px-7 rounded-full bg-white text-sm font-bold cursor-pointer"
          >
            {t('Envoyer un colis', 'Send a parcel')}
          </button>
        </div>
      ) : (
        <ul className="divide-y divide-[var(--rova-border)]">
          {rides.map((ride) => (
            <li key={ride.id} className="py-4">
              <button type="button" onClick={() => openShipmentDetail(ride.id)} className="w-full text-left cursor-pointer">
                <span className="flex items-center justify-between gap-3 text-xs text-[var(--rova-muted)]">
                  <span className="inline-flex items-center gap-1.5">
                    {ride.status === 'scheduled' && <CalendarClock className="w-3.5 h-3.5" />}
                    {[isDelivery(ride.vehicleCategory) ? t('Livraison', 'Delivery') : t('Course', 'Ride'), when(ride)].filter(Boolean).join(' · ')}
                  </span>
                  <span className="font-semibold text-[var(--rova-ink)]">{getStatusLabel(ride.status, lang, isDelivery(ride.vehicleCategory))}</span>
                </span>
                <span className="mt-2 flex items-center gap-3">
                  <img src={deliveryVehicle(ride.vehicleCategory)?.image || berline} alt="" className="w-14 h-10 object-contain shrink-0" />
                  <span className="min-w-0 flex-1 space-y-1.5 text-[15px] font-semibold">
                    <span className="flex items-center gap-2.5">
                      <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-[var(--rova-accent)] shrink-0" />
                      <span className="truncate">{ride.pickupAddress}</span>
                    </span>
                    <span className="flex items-center gap-2.5">
                      <span aria-hidden="true" className="w-2.5 h-2.5 rounded-none bg-[var(--rova-accent)] shrink-0" />
                      <span className="truncate">{ride.primaryDestinationLabel || t('Destination', 'Destination')}{ride.stopCount > 1 ? ` + ${ride.stopCount - 1}` : ''}</span>
                    </span>
                  </span>
                  <span className="font-display text-lg font-bold tabular-nums shrink-0">{formatFare(ride.quotedPrice)}</span>
                  <ChevronRight className="w-4 h-4 text-[var(--rova-muted)] shrink-0" />
                </span>
              </button>
              {tab === 'past' && (
                <button
                  type="button"
                  onClick={() => void repeatDelivery(ride)}
                  className="mt-3 min-h-[44px] px-4 rounded-full bg-[var(--rova-surface)] hover:bg-[var(--rova-surface-2)] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {isDelivery(ride.vehicleCategory) ? t('Refaire cette livraison', 'Send again') : t('Refaire ce trajet', 'Ride again')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      </div>
    </div>
  );
}
