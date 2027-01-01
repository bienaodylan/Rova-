-- Contrôle des voitures : dossiers photo, avis de propreté, suspension, suggestions de lieux.
alter table public.drivers add column if not exists vehicle_model text;
alter table public.drivers add column if not exists suspension_reason text check (suspension_reason in ('photos_due', 'complaints', 'manual'));
alter table public.drivers add column if not exists photos_due_at timestamptz;
create index if not exists idx_drivers_photos_due on public.drivers(photos_due_at) where approval_status = 'approved';

create table if not exists public.driver_checks (
  id uuid primary key,
  driver_uid text not null references public.drivers(uid) on delete cascade,
  kind text not null check (kind in ('signup', 'refresh')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  note text,
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists idx_driver_checks_one_pending on public.driver_checks(driver_uid) where status = 'pending';
create index if not exists idx_driver_checks_driver on public.driver_checks(driver_uid, created_at desc);

create table if not exists public.ride_cleanliness (
  delivery_id text primary key references public.deliveries(id) on delete cascade,
  driver_uid text not null,
  rider_uid text not null,
  clean boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_ride_cleanliness_driver on public.ride_cleanliness(driver_uid, created_at desc);

-- Lecture et écriture par le serveur seulement.
alter table public.driver_checks enable row level security;
alter table public.ride_cleanliness enable row level security;
revoke all on public.driver_checks, public.ride_cleanliness from anon, authenticated;

-- Un chauffeur ne peut pas se valider lui-même : plus aucune écriture directe.
drop policy if exists "drivers_self_or_admin" on public.drivers;
drop policy if exists "drivers_self_select" on public.drivers;
drop policy if exists "driver_dispatch_self_write" on public.driver_dispatch;

-- Photos privées des chauffeurs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('driver-files', 'driver-files', false, 3145728, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Lieux demandés par au moins 5 clients différents en 60 jours : jamais l'adresse d'une seule personne.
create or replace function public.popular_destinations()
returns table (address text, lat double precision, lng double precision, riders bigint)
language sql stable security definer set search_path = ''
as $$
  select mode() within group (order by s.address), avg(s.lat), avg(s.lng), count(distinct s.merchant_uid)
  from public.delivery_stops s
  where s.created_at > now() - interval '60 days' and s.status not in ('cancelled', 'failed')
  group by round(s.lat::numeric, 3), round(s.lng::numeric, 3)
  having count(distinct s.merchant_uid) >= 5
  order by 4 desc
  limit 40;
$$;
revoke all on function public.popular_destinations() from public, anon, authenticated;
grant execute on function public.popular_destinations() to service_role;
