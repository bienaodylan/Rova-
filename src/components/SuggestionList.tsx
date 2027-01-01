import React from 'react';
import { Bookmark, Building2, Clock, GraduationCap, Hospital, Hotel, LucideIcon, MapPin, Plane, ShoppingBag, ShoppingBasket, Ticket, BusFront, Repeat } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { tidyName } from '../lib/placeNames';
import { PlaceKind, Suggestion } from '../lib/suggestions';

const KIND_ICON: Record<PlaceKind, LucideIcon> = {
  airport: Plane, mall: ShoppingBag, market: ShoppingBasket, hospital: Hospital, school: GraduationCap,
  office: Building2, station: BusFront, hotel: Hotel, leisure: Ticket, area: MapPin, place: MapPin,
};

const iconFor = (s: Suggestion): LucideIcon =>
  s.reason === 'habit' ? Repeat : s.reason === 'saved' ? Bookmark : s.reason === 'recent' ? Clock : KIND_ICON[s.kind];

/** Les destinations proposées : un appui mène directement au prix. */
export function SuggestionList({ items, onSelect }: { items: Suggestion[]; onSelect: (item: Suggestion) => void }) {
  const { t } = useLanguage();
  return (
    <ul aria-label={t('Destinations proposées', 'Suggested destinations')}>
      {items.map((item) => {
        const Icon = iconFor(item);
        const detail = item.reason === 'habit' ? t('Votre trajet habituel', 'Your usual ride') : item.detail;
        return (
          <li key={item.id}>
            <button type="button" onClick={() => onSelect(item)} className="w-full min-h-[64px] py-2 flex items-center gap-3.5 text-left rounded-2xl active:bg-[var(--rova-surface)] cursor-pointer">
              <span aria-hidden="true" className="w-11 h-11 rounded-full bg-[var(--rova-accent-soft)] text-[var(--rova-accent-text)] flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold leading-snug truncate">{tidyName(item.title)}</span>
                {detail && <span className="block text-sm text-[var(--rova-muted)] truncate">{detail}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
