-- Rovia taxi : ajoute la voiture aux catégories de véhicules.
begin;
alter table public.drivers drop constraint if exists drivers_vehicle_category_check;
alter table public.drivers add constraint drivers_vehicle_category_check check (
  vehicle_category in ('car','motorcycle','cargo_motorcycle','tricycle','cargo_van','commercial_van','truck')
);
update public.cities
  set allowed_vehicles = array_prepend('car', allowed_vehicles)
  where currency = 'XOF' and not ('car' = any(allowed_vehicles));
commit;
