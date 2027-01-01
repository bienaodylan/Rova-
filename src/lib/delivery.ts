import moto from '../assets/cars/moto.webp';
import camionnette from '../assets/cars/camionnette.webp';
import camion from '../assets/cars/camion.webp';
import { VehicleCategory } from '../types/rova';

export interface DeliveryVehicle {
  id: VehicleCategory;
  name: [string, string];
  load: [string, string];
  image: string;
}

/** Les trois véhicules de livraison proposés aux clients. */
export const DELIVERY_VEHICLES: DeliveryVehicle[] = [
  { id: 'motorcycle', name: ['Moto', 'Motorbike'], load: ['20 kg', '20 kg'], image: moto },
  { id: 'cargo_van', name: ['Camionnette', 'Van'], load: ['600 kg', '600 kg'], image: camionnette },
  { id: 'truck', name: ['Camion', 'Truck'], load: ['3 tonnes', '3 tonnes'], image: camion },
];

export const MAX_STOPS = 10;
export const isDelivery = (category: VehicleCategory) => category !== 'car';
export const deliveryVehicle = (category: VehicleCategory) => DELIVERY_VEHICLES.find((v) => v.id === category);
export const validPhone = (phone: string) => phone.replace(/\D/g, '').length >= 8;
