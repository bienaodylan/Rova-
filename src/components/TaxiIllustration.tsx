import React from 'react';
import berline from '../assets/cars/berline.webp';

/** La voiture Rovia, en décor. Le vrai modèle dépend du chauffeur. */
export function TaxiIllustration({ className = '' }: { className?: string }) {
  return <img src={berline} alt="" width={720} height={360} className={`object-contain ${className}`} />;
}
