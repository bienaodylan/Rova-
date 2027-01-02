-- Copie des rues et lieux OpenStreetMap, par case de 0,04 degré. Serveur uniquement.
create table if not exists public.osm_tiles (
  key text primary key,
  data jsonb not null,
  fetched_at timestamptz not null default now()
);
alter table public.osm_tiles enable row level security;
revoke all on public.osm_tiles from anon, authenticated;
