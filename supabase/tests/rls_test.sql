-- Lokalni test pravila pristupa. Pokreće se posle local_stub.sql i migracija.
-- Svaki blok ispisuje OK ili prekida test greškom.
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on

\set ADMIN   '''00000000-0000-0000-0000-00000000000a'''
\set ANA     '''00000000-0000-0000-0000-0000000000c1'''
\set BORIS   '''00000000-0000-0000-0000-0000000000c2'''
\set PENDING '''00000000-0000-0000-0000-0000000000d1'''
\set BLOCKED '''00000000-0000-0000-0000-0000000000b1'''

-- Pomoćna: očekuje da SQL baci grešku
create function pg_temp.expect_error(sql text, label text) returns text language plpgsql as $$
begin
  execute sql;
  raise exception 'TEST PAO (očekivana greška nije bačena): %', label;
exception when others then
  if sqlerrm like 'TEST PAO%' then raise; end if;
  return 'OK  ' || label || '  → ' || sqlerrm;
end $$;
create function pg_temp.check(cond boolean, label text) returns text language plpgsql as $$
begin
  if not cond then raise exception 'TEST PAO: %', label; end if;
  return 'OK  ' || label;
end $$;
grant execute on function pg_temp.expect_error(text, text), pg_temp.check(boolean, text) to authenticated, anon, service_role;

-- 1. Registracija pravi profil na čekanju
insert into auth.users (id, email, raw_user_meta_data) values
  (:ADMIN,   'admin@test.rs', '{"full_name":"Admin"}'),
  (:ANA,     'ana@test.rs',   '{"full_name":"Ana"}'),
  (:BORIS,   'boris@test.rs', '{"full_name":"Boris"}'),
  (:PENDING, 'cek@test.rs',   '{"full_name":"Čeka"}'),
  (:BLOCKED, 'blok@test.rs',  '{"full_name":"Blok"}');
select pg_temp.check((select count(*) from profiles where status = 'pending' and role = 'client') = 5, 'novi nalozi su klijenti na čekanju');

-- Prvi admin se postavlja ručno (SQL editor)
update profiles set role = 'admin', status = 'active' where id = :ADMIN;

-- 2. Korisnik na čekanju ne može sam sebe da odobri
select set_config('request.jwt.claim.sub', :PENDING, false); set role authenticated;
select pg_temp.expect_error($$update profiles set status = 'active' where id = auth.uid()$$, 'korisnik ne može sam da se odobri');
select pg_temp.expect_error($$update profiles set role = 'admin' where id = auth.uid()$$, 'korisnik ne može sebi da da admin ulogu');
update profiles set full_name = 'Čeka Čekić' where id = auth.uid();
select pg_temp.check((select full_name from profiles where id = auth.uid()) = 'Čeka Čekić', 'korisnik menja svoje ime');
select pg_temp.check((select count(*) from profiles) = 1, 'korisnik vidi samo svoj profil');
select pg_temp.check((select count(*) from categories) = 13, 'kategorije su vidljive');
reset role;

-- 3. Admin odobrava i blokira
select set_config('request.jwt.claim.sub', :ADMIN, false); set role authenticated;
update profiles set status = 'active' where id in (:ANA, :BORIS, :BLOCKED);
select pg_temp.check((select count(*) from profiles) = 5, 'admin vidi sve profile');
select pg_temp.check((select approved_at is not null from profiles where id = :ANA), 'odobrenje upisuje datum');
select pg_temp.expect_error($$update profiles set status = 'blocked' where id = auth.uid()$$, 'admin ne može sebe da blokira');

-- 4. Admin pravi edukacije: objavljenu sa transkriptom i nacrt
insert into lessons (id, title, slug, description, category_id, video_provider, video_id, duration_sec, transcript, is_published)
values ('11111111-1111-1111-1111-111111111111', 'Šta je lot i kako funkcioniše?', 'sta-je-lot-i-kako-funkcionise',
        'Objašnjenje lota', (select id from categories where slug = 'sta-je-lot'), 'bunny', 'guid-1', 512,
        '[00:00] Uvod. [04:15] Lot je jedinica veličine pozicije na Forex tržištu.', true),
       ('22222222-2222-2222-2222-222222222222', 'Nacrt lekcije', 'nacrt-lekcije', '', null, 'bunny', null, 0, '', false);
select pg_temp.check((select published_at is not null and index_status = 'pending' from lessons where slug = 'sta-je-lot-i-kako-funkcionise'), 'objava upisuje datum, transkript čeka indeksiranje');
reset role;
select pg_temp.check((select count(*) from notifications where kind = 'lesson') = 4, 'obaveštenje o novoj edukaciji ide aktivnim članovima (4)');
set role authenticated;
select pg_temp.expect_error($$insert into lessons (title, slug, video_provider, is_published) values ('Bez videa', 'bez-videa', 'bunny', true)$$, 'objavljena edukacija mora da ima video');
select pg_temp.check((select (admin_overview() ->> 'members_pending')::int) = 1, 'admin statistika radi');
insert into announcements (title, body) values ('Uživo predavanje u četvrtak', 'U 20h.');
reset role;
select pg_temp.check((select count(*) from notifications where kind = 'announcement') = 4, 'obaveštenje od admina ide svim aktivnim');
set role authenticated;
reset role;

-- Blokiramo jednog korisnika posle objave
update profiles set status = 'blocked' where id = :BLOCKED;

-- 5. Aktivan klijent
select set_config('request.jwt.claim.sub', :ANA, false); set role authenticated;
select pg_temp.check((select count(*) from lessons) = 1, 'klijent vidi samo objavljene edukacije');
select pg_temp.expect_error($$insert into lessons (title, slug) values ('Hak', 'hak')$$, 'klijent ne može da doda edukaciju');
delete from categories;
select pg_temp.check((select count(*) from categories) = 13, 'klijent ne može da briše kategorije');
select pg_temp.check((select count(*) from lesson_chunks) = 0, 'klijent ne čita AI delove direktno');
select pg_temp.expect_error($$select match_lesson_chunks(array_fill(0.1::real, array[1536])::extensions.vector, 5, 0)$$, 'klijent ne poziva vektorsku pretragu');
select pg_temp.expect_error($$select admin_overview()$$, 'klijent ne vidi admin statistiku');
select pg_temp.check((select count(*) from search_lessons('sta je LOT')) = 1, 'pretraga bez dijakritika nalazi „Šta je lot“');
select pg_temp.check((select count(*) from search_lessons('forex pozicije')) = 1, 'pretraga po transkriptu');
select pg_temp.check((select count(*) from search_lessons('bitcoin')) = 0, 'pretraga bez pogotka');
select track_lesson_view('11111111-1111-1111-1111-111111111111');
select track_lesson_view('11111111-1111-1111-1111-111111111111');
select save_lesson_progress('11111111-1111-1111-1111-111111111111', 255, null);
select pg_temp.check((select view_count = 2 and position_sec = 255 and not completed from lesson_progress), 'praćenje gledanja i pozicije');
select save_lesson_progress('11111111-1111-1111-1111-111111111111', 512, true);
select pg_temp.check((select completed and completed_at is not null from lesson_progress), 'lekcija označena kao završena');
select pg_temp.expect_error($$select track_lesson_view('22222222-2222-2222-2222-222222222222')$$, 'nacrt se ne može otvoriti');
insert into saved_lessons (user_id, lesson_id) values (auth.uid(), '11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error($$insert into saved_lessons (user_id, lesson_id) values ('00000000-0000-0000-0000-0000000000c2', '11111111-1111-1111-1111-111111111111')$$, 'ne može se čuvati u tuđe ime');
select pg_temp.check((select count(*) from notifications) = 3, 'klijent vidi svoja obaveštenja (odobrenje, lekcija, objava)');
select mark_notifications_read();
select pg_temp.check((select count(*) from notifications where read_at is null) = 0, 'označavanje pročitanih');
select pg_temp.check((select count(*) from member_directory) = 5 and (select count(*) from information_schema.columns where table_name = 'member_directory' and column_name = 'email') = 0, 'imenik članova bez emaila');

-- Forum: tema sa pokušajem lažnog autora i pina
insert into forum_threads (id, category_id, author_id, title, body, is_pinned, like_count)
values ('33333333-3333-3333-3333-333333333333', (select id from forum_categories where slug = 'pitanja-pocetnika'),
        auth.uid(), 'Koliki lot za početak?', 'Imam 500 €, koliki lot da koristim?', true, 999);
select pg_temp.check((select not is_pinned and like_count = 0 from forum_threads), 'član ne može sam da pinuje ili menja lajkove');
insert into storage.objects (bucket_id, name) values ('forum-images', '00000000-0000-0000-0000-0000000000c1/grafikon.png');
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) values ('forum-images', '00000000-0000-0000-0000-0000000000c2/tudje.png')$$, 'slika se ne može postaviti u tuđi folder');
reset role;

-- 6. Drugi klijent odgovara i lajkuje
select set_config('request.jwt.claim.sub', :BORIS, false); set role authenticated;
insert into forum_posts (id, thread_id, author_id, body) values ('44444444-4444-4444-4444-444444444444', '33333333-3333-3333-3333-333333333333', auth.uid(), 'Kreni sa mikro lotom 0.01.');
insert into forum_likes (user_id, thread_id) values (auth.uid(), '33333333-3333-3333-3333-333333333333');
select pg_temp.expect_error($$insert into forum_likes (user_id, thread_id) values (auth.uid(), '33333333-3333-3333-3333-333333333333')$$, 'dupli lajk nije moguć');
select pg_temp.check((select reply_count = 1 and like_count = 1 from forum_threads), 'brojači odgovora i lajkova');
select pg_temp.check((select count(*) from search_forum('mikro lot')) = 1, 'pretraga foruma uključuje odgovore');
update forum_threads set title = 'Hakovano' where id = '33333333-3333-3333-3333-333333333333';
select pg_temp.check((select title from forum_threads) = 'Koliki lot za početak?', 'tuđa tema se ne može menjati');
delete from forum_threads where id = '33333333-3333-3333-3333-333333333333';
select pg_temp.check((select count(*) from forum_threads) = 1, 'tuđa tema se ne može obrisati');
reset role;
select pg_temp.check((select count(*) from notifications where user_id = :ANA and kind = 'forum') = 1, 'autor teme dobija obaveštenje o odgovoru');

-- 7. Admin moderira: zaključava temu, briše tuđi odgovor
select set_config('request.jwt.claim.sub', :ADMIN, false); set role authenticated;
update forum_threads set is_locked = true where id = '33333333-3333-3333-3333-333333333333';
delete from forum_posts where id = '44444444-4444-4444-4444-444444444444';
select pg_temp.check((select is_locked and reply_count = 0 from forum_threads), 'admin zaključava temu i briše odgovor');
select pg_temp.check((select count(*) from admin_lesson_stats() where views = 2) = 1, 'statistika gledanja');
reset role;

select set_config('request.jwt.claim.sub', :BORIS, false); set role authenticated;
select pg_temp.expect_error($$insert into forum_posts (thread_id, author_id, body) values ('33333333-3333-3333-3333-333333333333', auth.uid(), 'još')$$, 'zaključana tema ne prima odgovore');
reset role;

-- 8. Blokirani i korisnik na čekanju nemaju pristup privatnom sadržaju
select set_config('request.jwt.claim.sub', :BLOCKED, false); set role authenticated;
select pg_temp.check((select count(*) from lessons) = 0 and (select count(*) from forum_threads) = 0, 'blokirani ne vidi edukacije ni forum');
select pg_temp.expect_error($$select track_lesson_view('11111111-1111-1111-1111-111111111111')$$, 'blokirani ne može da gleda');
reset role;
select set_config('request.jwt.claim.sub', :PENDING, false); set role authenticated;
select pg_temp.check((select count(*) from lessons) = 0 and (select count(*) from member_directory) = 0, 'korisnik na čekanju ne vidi sadržaj');
reset role;

-- 9. Gost (anon)
select set_config('request.jwt.claim.sub', '', false); set role anon;
select pg_temp.check((select count(*) from categories) = 13, 'gost vidi nazive kategorija');
select pg_temp.expect_error($$select count(*) from lessons$$, 'gost nema pristup edukacijama');
reset role;

-- 10. Server (service_role): vektorska pretraga
set role service_role;
insert into lesson_chunks (lesson_id, chunk_index, start_sec, end_sec, content, embedding)
values ('11111111-1111-1111-1111-111111111111', 0, 255, 470, 'Lot je jedinica veličine pozicije.', array_fill(0.1::real, array[1536])::extensions.vector);
select pg_temp.check((select count(*) from match_lesson_chunks(array_fill(0.1::real, array[1536])::extensions.vector, 5, 0.5)) = 1, 'vektorska pretraga nalazi deo transkripta');
reset role;

select 'SVI TESTOVI PROŠLI';
