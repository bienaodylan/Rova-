import React, { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import {
  Check,
  Eye,
  HelpCircle,
  Loader2,
  MapPin,
  Phone,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { isSupabaseConfigured, supabaseApiFetch } from '../lib/supabase';
import { DeliveryRecord, DeliveryStatus, DeliveryStopRecord } from '../types/rova';
import {
  DELIVERY_STATUS_ORDER,
  getPaymentMethodLabelEn,
  getStatusLabel,
  getVehicleLabel,
  STATUS_META,
} from '../lib/logistics';
import { deliveryVehicle, isDelivery } from '../lib/delivery';
import berline from '../assets/cars/berline.webp';
import { MapMarkerItem, RovaMap } from './RovaMap';
import { BottomSheet } from './BottomSheet';
import { useRovaApp } from '../context/RovaAppContext';
import { useLanguage } from '../context/LanguageContext';

interface ShipmentDetailContentProps {
  delivery: DeliveryRecord;
  onOpenPublicTracking: (token: string) => void;
}

export function ShipmentDetailContent({
  delivery,
  onOpenPublicTracking,
}: ShipmentDetailContentProps) {
  const { lang, t, formatLocalMoney } = useLanguage();
  const { busy, cancelDelivery, openSupportSheet } = useRovaApp();

  const parcel = isDelivery(delivery.vehicleCategory);
  const [stops, setStops] = useState<DeliveryStopRecord[]>([]);
  const [loadingStops, setLoadingStops] = useState(true);
  const [routeCoords, setRouteCoords] = useState<[number, number][]>([]);

  useEffect(() => {
    setLoadingStops(true);
    if (isSupabaseConfigured()) {
      let cancelled = false;
      void supabaseApiFetch<{ stops: DeliveryStopRecord[] }>(
        `/api/v1/deliveries/${encodeURIComponent(delivery.id)}/stops`
      )
        .then((res) => {
          if (!cancelled) setStops(res.stops || []);
        })
        .catch(() => {
          if (!cancelled) setStops([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingStops(false);
        });
      return () => {
        cancelled = true;
      };
    }

    const unsub = onSnapshot(
      query(
        collection(db, 'deliveries', delivery.id, 'stops'),
        where('merchantUid', '==', delivery.merchantUid),
        orderBy('sequence', 'asc')
      ),
      (snap) => {
        setStops(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DeliveryStopRecord, 'id'>) })));
        setLoadingStops(false);
      },
      () => {
        setLoadingStops(false);
      }
    );
    return () => unsub();
  }, [delivery.id, delivery.merchantUid]);

  useEffect(() => {
    if (stops.length === 0) {
      setRouteCoords([]);
      return;
    }
    let cancelled = false;
    const points = [
      { lat: delivery.pickupLat, lng: delivery.pickupLng },
      ...stops.map((s) => ({ lat: s.lat, lng: s.lng })),
    ];
    fetch('/api/geo/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ coordinates: points }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && Array.isArray(data.geometry)) {
          setRouteCoords(data.geometry);
        }
      })
      .catch(() => {
        if (!cancelled) setRouteCoords(points.map((p) => [p.lat, p.lng]));
      });
    return () => {
      cancelled = true;
    };
  }, [delivery.pickupLat, delivery.pickupLng, stops]);

  const markers: MapMarkerItem[] = useMemo(() => {
    const list: MapMarkerItem[] = [
      {
        id: 'pickup',
        lat: delivery.pickupLat,
        lng: delivery.pickupLng,
        kind: 'pickup',
        label: delivery.pickupAddress,
      },
    ];
    stops.forEach((s) => {
      list.push({
        id: s.id,
        lat: s.lat,
        lng: s.lng,
        kind: 'stop',
        sequence: s.sequence,
        label: `#${s.sequence} ${s.recipientName}`,
      });
    });
    if (typeof delivery.driverLat === 'number' && typeof delivery.driverLng === 'number') {
      list.push({
        id: 'driver',
        lat: delivery.driverLat,
        lng: delivery.driverLng,
        kind: 'driver',
        label: delivery.driverName || t('Chauffeur Rovia', 'Rovia Driver'),
      });
    }
    return list;
  }, [delivery, stops, t]);

  const timelineSteps: Array<{ key: DeliveryStatus; label: string }> = [
    { key: 'pending', label: parcel ? t('Livraison confirmée', 'Delivery confirmed') : t('Course confirmée', 'Ride confirmed') },
    { key: 'driver_assigned', label: parcel ? t('Livreur trouvé', 'Courier found') : t('Chauffeur trouvé', 'Driver found') },
    { key: 'driver_approaching_pickup', label: parcel ? t('Livreur en route', 'Courier on the way') : t('Chauffeur en route', 'Heading to pickup') },
    { key: 'package_collected', label: parcel ? t('Colis récupéré', 'Parcel collected') : t('Client à bord', 'On board') },
    { key: 'in_transit', label: parcel ? t('En livraison', 'In transit') : t('Course en cours', 'In transit') },
    { key: 'arrived', label: t('Arrivé à destination', 'Arrived at destination') },
    { key: 'delivered', label: parcel ? t('Livré', 'Delivered') : t('Terminée', 'Completed') },
  ];

  const currentRank = DELIVERY_STATUS_ORDER.indexOf(delivery.status);
  const canCancel =
    delivery.status === 'pending' ||
    delivery.status === 'scheduled' ||
    delivery.status === 'driver_assigned' ||
    delivery.status === 'driver_approaching_pickup';
  const isPostPickup =
    delivery.status === 'package_collected' ||
    delivery.status === 'in_transit' ||
    delivery.status === 'approaching_recipient' ||
    delivery.status === 'arrived';
  const hasReliableEta =
    typeof delivery.estimatedDurationMin === 'number' &&
    delivery.estimatedDurationMin > 0 &&
    !['delivered', 'cancelled', 'failed'].includes(delivery.status);
  const hasLiveGps =
    typeof delivery.driverLat === 'number' && typeof delivery.driverLng === 'number';

  return (
    <div className="space-y-6">
      {/* Map-First Operational View */}
      <div className="overflow-hidden rounded-none border border-[var(--rova-border)]">
        <RovaMap
          center={[delivery.pickupLat, delivery.pickupLng]}
          markers={markers}
          routeCoordinates={routeCoords}
          heightClass="h-[230px] sm:h-[260px]"
          className="rounded-none border-0"
        />
      </div>

      {/* Status & Financial Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[var(--rova-border)]">
        <div className="space-y-0.5">
          <p className="font-mono text-xs text-[var(--rova-muted)]">{delivery.reference}</p>
          <p className={`font-display text-base font-bold ${STATUS_META[delivery.status]?.text || 'text-[var(--rova-ink)]'}`}>
            {getStatusLabel(delivery.status, lang, parcel)}
          </p>
          <p className="text-xs text-[var(--rova-muted)]">
            {getVehicleLabel(delivery.vehicleCategory, lang)}
            <span aria-hidden="true"> · </span>
            <span className="font-mono tabular-nums">{delivery.totalDistanceKm.toFixed(1)} km</span>
            {hasReliableEta && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-mono tabular-nums">~{delivery.estimatedDurationMin} min</span>
              </>
            )}
          </p>
        </div>

        <div className="text-right">
          <p className="font-mono text-lg font-bold text-[var(--rova-ink)] tabular-nums">
            {formatLocalMoney(delivery.quotedPrice, delivery.currency)}
          </p>
          <p className="text-xs text-[var(--rova-muted)] mt-0.5">
            {getPaymentMethodLabelEn(delivery.paymentMethod)}
          </p>
        </div>
      </div>

      {/* Courier & Vehicle Row */}
      <div className="flex items-center justify-between gap-3 py-1">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-10 rounded-none bg-[var(--rova-surface)] flex items-center justify-center shrink-0">
            <img src={deliveryVehicle(delivery.vehicleCategory)?.image || berline} alt="" className="w-9 h-8 object-contain" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--rova-ink)] truncate">
              {delivery.driverName || parcel ? t('Recherche d’un livreur', 'Finding a courier') : t('Recherche d’un chauffeur', 'Finding a driver')}
            </p>
            <p className="text-xs text-[var(--rova-muted)] truncate">
              {parcel ? delivery.packageType : getVehicleLabel(delivery.vehicleCategory, lang)}
            </p>
          </div>
        </div>
        {hasLiveGps && (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 shrink-0">
            <span className="w-2 h-2 rounded-full bg-emerald-600" aria-hidden="true" />
            <span>{t('GPS actif', 'Live GPS')}</span>
          </span>
        )}
      </div>

      {/* Linear Vertical Progress Spine */}
      {delivery.status !== 'cancelled' && delivery.status !== 'failed' && (
        <div className="space-y-3 pt-2 border-t border-[var(--rova-border)]">
          <h3 className="text-xs font-medium text-[var(--rova-muted)]">
            {t('Progression', 'Status timeline')}
          </h3>
          <div className="relative pl-6 space-y-3">
            <div className="absolute left-[7px] top-2 bottom-2 w-px bg-[var(--rova-border)]" aria-hidden="true" />
            {timelineSteps.map((step) => {
              const stepRank = DELIVERY_STATUS_ORDER.indexOf(step.key);
              const done = currentRank >= stepRank && currentRank >= 0;
              const isCurrent = delivery.status === step.key;
              return (
                <div key={step.key} className="relative flex items-center gap-3 text-sm">
                  <span
                    className={`absolute -left-6 w-4 h-4 rounded-full flex items-center justify-center border ${
                      isCurrent
                        ? 'border-[var(--rova-accent)] bg-[var(--rova-accent)] text-[var(--rova-on-accent)]'
                        : done
                        ? 'border-[var(--rova-ink)] bg-[var(--rova-accent)] text-white'
                        : 'border-[var(--rova-border)] bg-white'
                    }`}
                  >
                    {(done || isCurrent) && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                  </span>
                  <span
                    className={
                      isCurrent
                        ? 'font-semibold text-[var(--rova-ink)]'
                        : done
                        ? 'text-[var(--rova-ink)]'
                        : 'text-[var(--rova-muted)]'
                    }
                  >
                    {step.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Route & Recipients Ledger */}
      <div className="space-y-2.5 pt-2 border-t border-[var(--rova-border)]">
        <h3 className="text-xs font-medium text-[var(--rova-muted)]">
          {t('Trajet', 'Trip')}
        </h3>

        <div className="rounded-none border border-[var(--rova-border)] bg-white px-4 divide-y divide-[var(--rova-border)]">
          <div className="py-3.5 flex items-start gap-3">
            <span className="mt-1.5 w-2.5 h-2.5 rounded-full bg-[var(--rova-accent)] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-[11px] text-[var(--rova-muted)]">{t('Départ', 'Pickup')}</p>
              <p className="text-sm font-medium text-[var(--rova-ink)]">{delivery.pickupAddress}</p>
              {delivery.pickupInstructions && (
                <p className="text-xs text-[var(--rova-muted)] mt-0.5">{delivery.pickupInstructions}</p>
              )}
            </div>
          </div>

          {loadingStops ? (
            <div className="py-5 flex items-center justify-center gap-2 text-xs text-[var(--rova-muted)]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{t('Chargement du trajet...', 'Loading stops...')}</span>
            </div>
          ) : (
            stops.map((stop) => (
              <div key={stop.id} className="py-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="mt-1.5 w-2.5 h-2.5 rounded-none bg-[var(--rova-accent)] shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--rova-ink)] truncate">
                        {stops.length > 1 ? `#${stop.sequence} · ` : ''}
                        {stop.recipientName}
                      </p>
                      <p className="text-xs text-[var(--rova-muted)]">{stop.address}</p>
                      <p className="text-[11px] text-[var(--rova-muted)] mt-0.5">
                        {stop.recipientPhone} · {getStatusLabel(stop.status, lang, parcel)}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-bold text-[var(--rova-ink)] bg-[var(--rova-surface)] px-3 py-1 rounded-full shrink-0 tabular-nums">
                    OTP {stop.otpCode}
                  </span>
                </div>

                {stop.proofType && (
                  <div className="flex items-center gap-1.5 text-xs text-emerald-700 pl-5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>
                      {t('Preuve validée :', 'Proof verified:')} {stop.proofType}
                      {stop.proofNotes ? ` · ${stop.proofNotes}` : ''}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pl-5">
                  {stop.recipientPhone && (
                    <a
                      href={`tel:${stop.recipientPhone}`}
                      className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 rounded-full border border-[var(--rova-border)] hover:border-[var(--rova-ink)] text-xs font-medium text-[var(--rova-ink)] transition-colors"
                    >
                      <Phone className="w-3 h-3" />
                      <span>{t('Appeler', 'Call')}</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenPublicTracking(stop.trackingToken)}
                    className="min-h-[34px] inline-flex items-center gap-1.5 px-3.5 rounded-full bg-[var(--rova-surface)] hover:bg-[var(--rova-border)] text-xs font-medium text-[var(--rova-ink)] transition-colors cursor-pointer"
                  >
                    <Eye className="w-3 h-3" />
                    <span>{t('Partager la course', 'Share ride')}</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Post-pickup Policy Notice */}
      {isPostPickup && (
        <div className="rounded-none border border-[var(--rova-border)] bg-[var(--rova-surface)]/70 px-4 py-3 text-xs text-[var(--rova-muted)] leading-relaxed">
          {t(
            'La course a commencé. Pour un problème, contactez l’assistance.',
            'Parcel is in driver custody. Contact support to initiate a secure return to sender.'
          )}
        </div>
      )}

      {/* Contextual State-Aware Actions */}
      <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-[var(--rova-border)]">
        <button
          type="button"
          onClick={() => openSupportSheet(delivery.id)}
          className="min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-full border border-[var(--rova-border)] hover:border-[var(--rova-ink)] text-xs font-semibold text-[var(--rova-ink)] transition-colors cursor-pointer"
        >
          <HelpCircle className="w-3.5 h-3.5" />
          <span>
            {isPostPickup
              ? t('Signaler un incident / Retour', 'Report incident / Return')
              : t('Contacter le support', 'Contact support')}
          </span>
        </button>
        {canCancel && (
          <button
            type="button"
            disabled={busy}
            onClick={() => cancelDelivery(delivery.id)}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-full border border-red-200 text-[var(--rova-accent-text)] hover:bg-red-50 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            <XCircle className="w-3.5 h-3.5" />
            <span>{t('Annuler la course', 'Cancel ride')}</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function ShipmentDetailSheet({
  onOpenPublicTracking,
}: {
  onOpenPublicTracking: (token: string) => void;
}) {
  const { t } = useLanguage();
  const { selectedDelivery, closeShipmentDetail } = useRovaApp();

  return (
    <BottomSheet
      open={Boolean(selectedDelivery)}
      onClose={closeShipmentDetail}
      size="lg"
      title={selectedDelivery?.reference || t('Détails de la course', 'Goment details')}
      subtitle={
        selectedDelivery
          ? `${selectedDelivery.pickupAddress} → ${selectedDelivery.primaryDestinationLabel || ''}`
          : undefined
      }
    >
      {selectedDelivery ? (
        <ShipmentDetailContent
          delivery={selectedDelivery}
          onOpenPublicTracking={(token) => {
            closeShipmentDetail();
            onOpenPublicTracking(token);
          }}
        />
      ) : (
        <div className="py-12 text-center text-sm text-[var(--rova-muted)]">
          <MapPin className="w-5 h-5 mx-auto mb-2 text-[var(--rova-muted)]" />
          {t('Sélectionnez une course.', 'Select a ride.')}
        </div>
      )}
    </BottomSheet>
  );
}
