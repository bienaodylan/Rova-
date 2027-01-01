import React from 'react';
import { useLanguage } from '../context/LanguageContext';
import { CARS, CarModel } from '../lib/cars';
import { TaxiIllustration } from './TaxiIllustration';

/** Les trois voitures, au même prix. */
export function CarPicker({ value, onSelect }: { value?: CarModel; onSelect: (car: CarModel) => void }) {
  const { lang } = useLanguage();
  return (
    <div className="grid grid-cols-3 gap-2">
      {CARS.map((car) => {
        const selected = value === car.id;
        return (
          <button
            key={car.id}
            type="button"
            aria-pressed={value ? selected : undefined}
            onClick={() => onSelect(car.id)}
            className={`rounded-[20px] px-1.5 pt-2.5 pb-3 text-center cursor-pointer transition-shadow bg-[var(--rova-surface)] ${
              selected ? 'shadow-[inset_0_0_0_2px_var(--rova-ink)]' : ''
            }`}
          >
            <TaxiIllustration car={car.id} className="w-full aspect-[1.75]" />
            <span className={`block mt-1 text-[13px] ${selected ? 'font-bold' : 'font-semibold'}`}>{lang === 'fr' ? car.fr : car.en}</span>
          </button>
        );
      })}
    </div>
  );
}
