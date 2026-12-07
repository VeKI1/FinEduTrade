-- =====================================================================
-- Eksplicitne dozvole za Data API (novi Supabase projekti ih više ne daju automatski).
-- Pristup redovima i dalje kontrolišu RLS pravila iz prve migracije.
-- =====================================================================
grant usage on schema public to anon, authenticated, service_role;

-- Gost (anon) vidi samo nazive kategorija
grant select on public.categories to anon;

-- Prijavljeni korisnici: RLS odlučuje koje redove smeju da vide i menjaju
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Serverske funkcije (Edge Functions)
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Isto i za tabele koje se dodaju kasnije
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
