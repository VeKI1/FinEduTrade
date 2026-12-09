-- =====================================================================
-- Sekcije sa zaključavanjem
-- Sekcije su kategorije, poređane po sort_order. Unutar sekcije lekcije idu po "position".
-- Sledeća sekcija se otključava kad član završi SVE objavljene lekcije iz svih prethodnih sekcija.
-- Administrator uvek vidi sve.
-- =====================================================================

alter table public.lessons add column if not exists position int not null default 0;
create index if not exists lessons_section_order_idx on public.lessons (category_id, position);

-- Stanje svih sekcija (koje imaju bar jednu objavljenu lekciju) za jednog korisnika
create or replace function public.section_states(p_user uuid)
returns table (category_id uuid, sort_order int, total int, done int, unlocked boolean)
language sql stable security definer
set search_path = public
as $$
  with s as (
    select c.id, c.sort_order,
           count(l.id)::int as total,
           count(l.id) filter (where p.completed)::int as done
    from public.categories c
    join public.lessons l on l.category_id = c.id and l.is_published
    left join public.lesson_progress p on p.lesson_id = l.id and p.user_id = p_user
    group by c.id, c.sort_order
  )
  select s.id, s.sort_order, s.total, s.done,
         coalesce(bool_and(s.done >= s.total) over (order by s.sort_order, s.id
                  rows between unbounded preceding and 1 preceding), true)
  from s
  order by s.sort_order, s.id;
$$;

-- Da li korisnik sme da gleda lekciju
create or replace function public.lesson_unlocked(p_lesson uuid, p_user uuid)
returns boolean language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = p_user and role = 'admin' and status = 'active')
      or coalesce((
           select case when l.category_id is null then true
                       else coalesce((select st.unlocked from public.section_states(p_user) st
                                      where st.category_id = l.category_id), true) end
           from public.lessons l where l.id = p_lesson), false);
$$;

-- Za aplikaciju: stanje sekcija prijavljenog člana
create or replace function public.my_sections()
returns table (category_id uuid, total int, done int, unlocked boolean)
language sql stable security definer
set search_path = public
as $$
  select st.category_id, st.total, st.done, st.unlocked or public.is_admin()
  from public.section_states(auth.uid()) st
  where public.is_member();
$$;

-- Gledanje i završetak: zaključana lekcija se ne broji i ne može se označiti kao završena
create or replace function public.track_lesson_view(p_lesson uuid)
returns void language plpgsql security definer
set search_path = public
as $$
begin
  if not public.is_member() then raise exception 'Nalog nije aktivan.'; end if;
  if not exists (select 1 from public.lessons where id = p_lesson and (is_published or public.is_admin())) then
    raise exception 'Edukacija ne postoji.';
  end if;
  if not public.lesson_unlocked(p_lesson, auth.uid()) then return; end if;
  insert into public.lesson_progress (user_id, lesson_id)
  values (auth.uid(), p_lesson)
  on conflict (user_id, lesson_id) do update
    set view_count = public.lesson_progress.view_count + 1,
        last_viewed_at = now();
  update public.profiles set last_seen_at = now() where id = auth.uid();
end $$;

create or replace function public.save_lesson_progress(p_lesson uuid, p_position int, p_completed boolean default null)
returns void language plpgsql security definer
set search_path = public
as $$
begin
  if not public.is_member() then raise exception 'Nalog nije aktivan.'; end if;
  if not exists (select 1 from public.lessons where id = p_lesson and (is_published or public.is_admin())) then
    raise exception 'Edukacija ne postoji.';
  end if;
  if not public.lesson_unlocked(p_lesson, auth.uid()) then
    raise exception 'Ova sekcija je još zaključana. Prvo završi prethodnu sekciju.';
  end if;
  insert into public.lesson_progress (user_id, lesson_id, position_sec, completed, completed_at)
  values (auth.uid(), p_lesson, greatest(coalesce(p_position, 0), 0),
          coalesce(p_completed, false), case when p_completed then now() end)
  on conflict (user_id, lesson_id) do update
    set position_sec   = greatest(coalesce(p_position, public.lesson_progress.position_sec), 0),
        completed      = coalesce(p_completed, public.lesson_progress.completed),
        completed_at   = case
                           when p_completed is true  then coalesce(public.lesson_progress.completed_at, now())
                           when p_completed is false then null
                           else public.lesson_progress.completed_at end,
        last_viewed_at = now();
end $$;

-- Javni program kursa (za javni sajt): samo nazivi i trajanje, bez videa i transkripta
create or replace function public.public_curriculum()
returns table (section_id uuid, section_name text, section_description text, lessons jsonb)
language sql stable security definer
set search_path = public
as $$
  select c.id, c.name, c.description,
         jsonb_agg(jsonb_build_object('title', l.title, 'duration_sec', l.duration_sec)
                   order by l.position, l.published_at)
  from public.categories c
  join public.lessons l on l.category_id = c.id and l.is_published
  group by c.id, c.name, c.description, c.sort_order
  order by c.sort_order, c.id;
$$;

revoke execute on function public.section_states(uuid), public.lesson_unlocked(uuid, uuid) from public, anon, authenticated;
grant execute on function public.section_states(uuid), public.lesson_unlocked(uuid, uuid) to service_role;
revoke execute on function public.my_sections() from public, anon;
grant execute on function public.my_sections(), public.track_lesson_view(uuid), public.save_lesson_progress(uuid, int, boolean) to authenticated;
grant execute on function public.public_curriculum() to anon, authenticated;

-- ---------------------------------------------------------------------
-- Linkovi do videa nisu čitljivi članovima (inače bi YouTube link zaključane
-- lekcije mogao da se pročita direktno iz baze i zaobiđe zaključavanje).
-- Video link daje samo server (video-url) posle provere; admin ga čita preko funkcije.
-- ---------------------------------------------------------------------
revoke select on public.lessons from anon, authenticated;
grant select (id, title, slug, description, category_id, video_provider, thumbnail_url, duration_sec, position,
              transcript, chapters, is_published, published_at, notified_at, index_status, index_error, indexed_at,
              created_by, created_at, updated_at)
  on public.lessons to authenticated;

create or replace function public.admin_lesson_video(p_lesson uuid)
returns table (video_id text, video_url text)
language plpgsql stable security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Samo za administratora.'; end if;
  return query select l.video_id, l.video_url from public.lessons l where l.id = p_lesson;
end $$;
revoke execute on function public.admin_lesson_video(uuid) from public, anon;
grant execute on function public.admin_lesson_video(uuid) to authenticated;

-- Pretraga vraća samo polja bez videa (definer, sa istim pravilima vidljivosti)
drop function if exists public.search_lessons(text, uuid);
create function public.search_lessons(p_query text, p_category uuid default null)
returns table (id uuid, title text, slug text, description text, category_id uuid, thumbnail_url text,
               duration_sec int, "position" int, published_at timestamptz, is_published boolean)
language sql stable security definer
set search_path = public, extensions
as $$
  with q as (
    select word from unnest(regexp_split_to_array(public.normalize_text(trim(coalesce(p_query, ''))), '\s+')) as word
    where char_length(word) >= 2
  )
  select l.id, l.title, l.slug, l.description, l.category_id, l.thumbnail_url, l.duration_sec, l.position, l.published_at, l.is_published
  from public.lessons l
  left join public.categories c on c.id = l.category_id
  where (public.is_admin() or (l.is_published and public.is_member()))
    and (p_category is null or l.category_id = p_category)
    and not exists (
      select 1 from q
      where public.normalize_text(l.title || ' ' || l.description || ' ' || coalesce(c.name, '') || ' ' || l.transcript)
            not like '%' || q.word || '%'
    )
  order by
    (select count(*) from q where public.normalize_text(l.title) like '%' || q.word || '%') desc,
    l.published_at desc nulls last;
$$;
revoke execute on function public.search_lessons(text, uuid) from public, anon;
grant execute on function public.search_lessons(text, uuid) to authenticated;
