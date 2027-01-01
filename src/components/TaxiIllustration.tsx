import React from 'react';
import { CARS, CarModel } from '../lib/cars';

/** Rendu studio d'une voiture Rovia. */
export function TaxiIllustration({ car = 'berline', className = '' }: { car?: CarModel; className?: string }) {
  const model = CARS.find((c) => c.id === car) ?? CARS[0];
  return <img src={model.src} alt="" draggable={false} className={`object-contain select-none pointer-events-none ${className}`} />;
}
