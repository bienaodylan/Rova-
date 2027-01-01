-- Valeurs par défaut manquantes dans la base de production (tables reprises de Firebase).
-- La migration appliquée en production sous ce nom contient aussi les tables de
-- 20261125170000, sans accès direct pour les clients : tout passe par le serveur.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'delivery_stops' and column_name = 'delivery_legacy_id') then
    alter table public.delivery_stops alter column delivery_legacy_id set default '';
    alter table public.drivers alter column legacy_id set default gen_random_uuid()::text;
    alter table public.incidents alter column legacy_id set default gen_random_uuid()::text;
  end if;
end $$;
alter table public.notifications alter column id set default gen_random_uuid()::text;
alter table public.businesses alter column id set default gen_random_uuid()::text;
alter table public.deliveries alter column id set default gen_random_uuid()::text;
revoke all on function public.accept_delivery_offer(text, text) from public, anon, authenticated;
grant execute on function public.accept_delivery_offer(text, text) to service_role;
