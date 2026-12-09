-- Test zaključavanja sekcija. Pokreće se na čistoj bazi posle svih migracija.
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
create function pg_temp.check(cond boolean, label text) returns text language plpgsql as $$
begin if not cond then raise exception 'TEST PAO: %', label; end if; return 'OK  ' || label; end $$;
create function pg_temp.expect_error(sql text, label text) returns text language plpgsql as $$
begin execute sql; raise exception 'TEST PAO (nema greške): %', label;
exception when others then if sqlerrm like 'TEST PAO%' then raise; end if; return 'OK  ' || label || '  → ' || sqlerrm; end $$;
grant execute on function pg_temp.check(boolean, text), pg_temp.expect_error(text, text) to authenticated, anon;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@t.rs'), ('00000000-0000-0000-0000-0000000000c1', 'ana@t.rs');
update profiles set status = 'active';
update profiles set role = 'admin' where email = 'admin@t.rs';
delete from categories;
insert into categories (id, name, slug, sort_order) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Početak', 'pocetak', 10),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'Otvaranje aplikacije', 'otvaranje-aplikacije', 20),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'Napredno', 'napredno', 30),
  ('aaaaaaaa-0000-0000-0000-000000000004', 'Prazna sekcija', 'prazna', 15);
insert into lessons (id, title, slug, category_id, position, video_provider, video_url, is_published) values
  ('bbbbbbbb-0000-0000-0000-000000000012', 'Drugi video', 'drugi', 'aaaaaaaa-0000-0000-0000-000000000001', 2, 'url', 'https://youtu.be/aaaaaaaaaaa', true),
  ('bbbbbbbb-0000-0000-0000-000000000011', 'Prvi video', 'prvi', 'aaaaaaaa-0000-0000-0000-000000000001', 1, 'url', 'https://youtu.be/aaaaaaaaaaa', true),
  ('bbbbbbbb-0000-0000-0000-000000000021', 'Instalacija', 'instalacija', 'aaaaaaaa-0000-0000-0000-000000000002', 1, 'url', 'https://youtu.be/aaaaaaaaaaa', true),
  ('bbbbbbbb-0000-0000-0000-000000000031', 'Napredna strategija', 'napredna', 'aaaaaaaa-0000-0000-0000-000000000003', 1, 'url', 'https://youtu.be/aaaaaaaaaaa', true),
  ('bbbbbbbb-0000-0000-0000-000000000032', 'Nacrt', 'nacrt', 'aaaaaaaa-0000-0000-0000-000000000003', 2, 'url', null, false);

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false); set role authenticated;
select pg_temp.check((select string_agg(unlocked::text, ',' order by c.sort_order) from my_sections() s join categories c on c.id = s.category_id) = 'true,false,false',
  'novi član: otključana samo prva sekcija (prazne sekcije se preskaču)');
select pg_temp.expect_error($$select save_lesson_progress('bbbbbbbb-0000-0000-0000-000000000021', 0, true)$$, 'ne može da završi lekciju iz zaključane sekcije');
select track_lesson_view('bbbbbbbb-0000-0000-0000-000000000021');
select pg_temp.check((select count(*) from lesson_progress) = 0, 'otvaranje zaključane lekcije se ne beleži');
select pg_temp.expect_error($$select lesson_unlocked('bbbbbbbb-0000-0000-0000-000000000021', auth.uid())$$, 'član ne poziva internu proveru direktno');
select save_lesson_progress('bbbbbbbb-0000-0000-0000-000000000011', 0, true);
select pg_temp.check((select not unlocked from my_sections() where category_id = 'aaaaaaaa-0000-0000-0000-000000000002'), 'pola prve sekcije nije dovoljno');
select save_lesson_progress('bbbbbbbb-0000-0000-0000-000000000012', 0, true);
select pg_temp.check((select string_agg(unlocked::text, ',' order by c.sort_order) from my_sections() s join categories c on c.id = s.category_id) = 'true,true,false',
  'cela prva sekcija → otključana druga');
select save_lesson_progress('bbbbbbbb-0000-0000-0000-000000000021', 0, true);
select pg_temp.check((select bool_and(unlocked) from my_sections()), 'druga sekcija → otključana treća (nacrt se ne računa)');
select save_lesson_progress('bbbbbbbb-0000-0000-0000-000000000011', 0, false);
select pg_temp.check((select string_agg(unlocked::text, ',' order by c.sort_order) from my_sections() s join categories c on c.id = s.category_id) = 'true,false,false',
  'poništeno „završeno“ ponovo zaključava naredne sekcije');
select pg_temp.expect_error($$select video_url from lessons limit 1$$, 'član ne može da pročita link do videa');
select pg_temp.expect_error($$select * from admin_lesson_video('bbbbbbbb-0000-0000-0000-000000000031')$$, 'član ne može ni preko admin funkcije');
select pg_temp.check((select count(*) from search_lessons('strategija')) = 1, 'pretraga radi bez kolona sa videom');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false); set role authenticated;
select pg_temp.check((select video_url from admin_lesson_video('bbbbbbbb-0000-0000-0000-000000000031')) like 'https://youtu.be/%', 'admin čita link preko funkcije');
select pg_temp.check((select bool_and(unlocked) from my_sections()), 'admin vidi sve sekcije otključane');
reset role;

set role service_role;
select pg_temp.check(not lesson_unlocked('bbbbbbbb-0000-0000-0000-000000000031', '00000000-0000-0000-0000-0000000000c1'), 'server (video) odbija zaključanu lekciju');
select pg_temp.check(lesson_unlocked('bbbbbbbb-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000000c1'), 'server pušta otključanu lekciju');
reset role;

select set_config('request.jwt.claim.sub', '', false); set role anon;
select pg_temp.check((select string_agg(section_name, ' | ') from public_curriculum()) = 'Početak | Otvaranje aplikacije | Napredno', 'gost vidi program kursa po redu');
select pg_temp.check((select lessons ->> 0 from public_curriculum() limit 1) like '%Prvi video%', 'lekcije u programu idu po redosledu');
select pg_temp.check((select count(*) from public_curriculum(), jsonb_array_elements(lessons) e where e ? 'video_url' or e ->> 'title' = 'Nacrt') = 0, 'program ne otkriva linkove ni nacrte');
select pg_temp.expect_error($$select count(*) from lessons$$, 'gost i dalje ne čita edukacije direktno');
reset role;
select 'SEKCIJE: SVI TESTOVI PROŠLI';
