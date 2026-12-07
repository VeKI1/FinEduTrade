-- =====================================================================
-- FinEdu Trade platforma — šema baze, uloge i pravila pristupa (RLS)
-- Pokreni ceo fajl jednom u Supabase: SQL Editor → New query → Run.
-- =====================================================================

create extension if not exists vector with schema extensions;
create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------
-- Pomoćna funkcija za pretragu bez dijakritika (č, ć, š, ž, đ)
-- ---------------------------------------------------------------------
create or replace function public.normalize_text(t text)
returns text language sql immutable parallel safe
set search_path = public, extensions
as $$ select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t, ''))) $$;

-- ---------------------------------------------------------------------
-- PROFILI I ULOGE
-- role:   admin | client      (gost = neprijavljen posetilac)
-- status: pending | active | blocked
-- ---------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  email        text not null,
  full_name    text not null default '' check (char_length(full_name) <= 80),
  bio          text not null default '' check (char_length(bio) <= 500),
  avatar_url   text,
  role         text not null default 'client'  check (role in ('admin', 'client')),
  status       text not null default 'pending' check (status in ('pending', 'active', 'blocked')),
  created_at   timestamptz not null default now(),
  approved_at  timestamptz,
  last_seen_at timestamptz
);
create index profiles_status_idx on public.profiles (status);

create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role = 'admin' and status = 'active');
$$;

create or replace function public.is_member()
returns boolean language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and status = 'active');
$$;

-- Novi korisnik iz Supabase Auth → profil koji čeka odobrenje
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, coalesce(new.email, ''),
          left(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 80));
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Korisnik sme da menja samo ime, opis i avatar. Uloga i status: samo admin.
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer
set search_path = public
as $$
begin
  if auth.uid() is null then  -- servisni ključ / SQL editor
    return new;
  end if;
  if not public.is_admin() then
    if new.role is distinct from old.role
       or new.status is distinct from old.status
       or new.email is distinct from old.email
       or new.approved_at is distinct from old.approved_at then
      raise exception 'Nemaš dozvolu da menjaš ulogu ili status naloga.';
    end if;
  else
    if new.id = auth.uid() and (new.role <> 'admin' or new.status <> 'active') then
      raise exception 'Administrator ne može sam sebi da ukine pristup.';
    end if;
  end if;
  if new.status = 'active' and old.status <> 'active' and new.approved_at is null then
    new.approved_at := now();
  end if;
  return new;
end $$;

create trigger profiles_guard
  before update on public.profiles
  for each row execute function public.guard_profile_update();

alter table public.profiles enable row level security;

create policy "profil: vidi svoj, admin sve"
  on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());

create policy "profil: menja svoj ili admin"
  on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- Članovi vide samo javna polja drugih članova (ime, avatar, uloga) — nikad email.
create or replace view public.member_directory as
  select id, full_name, avatar_url, role, bio, created_at
  from public.profiles
  where public.is_member();
revoke all on public.member_directory from anon, public;
grant select on public.member_directory to authenticated;

-- ---------------------------------------------------------------------
-- KATEGORIJE I EDUKACIJE
-- ---------------------------------------------------------------------
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 60),
  slug        text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description text not null default '' check (char_length(description) <= 300),
  sort_order  int  not null default 0,
  created_at  timestamptz not null default now()
);

create table public.lessons (
  id             uuid primary key default gen_random_uuid(),
  title          text not null check (char_length(title) between 3 and 140),
  slug           text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description    text not null default '' check (char_length(description) <= 2000),
  category_id    uuid references public.categories (id) on delete set null,
  video_provider text not null default 'bunny' check (video_provider in ('bunny', 'url')),
  video_id       text,       -- Bunny Stream video GUID
  video_url      text,       -- ili direktan link (YouTube / mp4)
  thumbnail_url  text,
  duration_sec   int  not null default 0 check (duration_sec >= 0),
  transcript     text not null default '',
  chapters       jsonb not null default '[]'::jsonb,  -- [{ "t": 255, "label": "Šta je lot" }]
  is_published   boolean not null default false,
  published_at   timestamptz,
  notified_at    timestamptz,
  index_status   text not null default 'none' check (index_status in ('none', 'pending', 'ok', 'error')),
  index_error    text,
  indexed_at     timestamptz,
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (jsonb_typeof(chapters) = 'array'),
  check (video_provider <> 'bunny' or video_id is not null or not is_published),
  check (video_provider <> 'url'   or video_url is not null or not is_published)
);
create index lessons_category_idx on public.lessons (category_id);
create index lessons_published_idx on public.lessons (is_published, published_at desc);

create or replace function public.touch_lesson()
returns trigger language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  if new.is_published and new.published_at is null then
    new.published_at := now();
  end if;
  if tg_op = 'UPDATE' and new.transcript is distinct from old.transcript then
    new.index_status := case when trim(new.transcript) = '' then 'none' else 'pending' end;
  end if;
  if tg_op = 'INSERT' and trim(new.transcript) <> '' then
    new.index_status := 'pending';
  end if;
  return new;
end $$;

create trigger lessons_touch
  before insert or update on public.lessons
  for each row execute function public.touch_lesson();

alter table public.categories enable row level security;
alter table public.lessons    enable row level security;

create policy "kategorije: svi čitaju" on public.categories
  for select to anon, authenticated using (true);
create policy "kategorije: admin piše" on public.categories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "edukacije: aktivni članovi vide objavljene, admin sve" on public.lessons
  for select to authenticated
  using (public.is_admin() or (is_published and public.is_member()));
create policy "edukacije: admin piše" on public.lessons
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Delovi transkripta za AI (embeddings). Klijenti ih ne čitaju direktno.
create table public.lesson_chunks (
  id          bigint generated always as identity primary key,
  lesson_id   uuid not null references public.lessons (id) on delete cascade,
  chunk_index int  not null,
  start_sec   int  not null,
  end_sec     int  not null,
  content     text not null,
  embedding   extensions.vector(1536) not null,
  created_at  timestamptz not null default now(),
  unique (lesson_id, chunk_index)
);
create index lesson_chunks_embedding_idx on public.lesson_chunks
  using hnsw (embedding extensions.vector_cosine_ops);

alter table public.lesson_chunks enable row level security;
create policy "delovi: samo admin čita" on public.lesson_chunks
  for select to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------
-- NAPREDAK, SAČUVANO
-- ---------------------------------------------------------------------
create table public.lesson_progress (
  user_id        uuid not null references public.profiles (id) on delete cascade,
  lesson_id      uuid not null references public.lessons (id) on delete cascade,
  position_sec   int  not null default 0 check (position_sec >= 0),
  completed      boolean not null default false,
  completed_at   timestamptz,
  view_count     int not null default 1,
  first_viewed_at timestamptz not null default now(),
  last_viewed_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);
create index lesson_progress_recent_idx on public.lesson_progress (user_id, last_viewed_at desc);

create table public.saved_lessons (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  lesson_id  uuid not null references public.lessons (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);

alter table public.lesson_progress enable row level security;
alter table public.saved_lessons   enable row level security;

create policy "napredak: svoj" on public.lesson_progress
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy "napredak: upis svog" on public.lesson_progress
  for insert to authenticated with check (user_id = auth.uid() and public.is_member());
create policy "napredak: izmena svog" on public.lesson_progress
  for update to authenticated using (user_id = auth.uid() and public.is_member())
  with check (user_id = auth.uid());

create policy "sačuvano: svoje" on public.saved_lessons
  for select to authenticated using (user_id = auth.uid());
create policy "sačuvano: dodaj" on public.saved_lessons
  for insert to authenticated with check (user_id = auth.uid() and public.is_member());
create policy "sačuvano: ukloni" on public.saved_lessons
  for delete to authenticated using (user_id = auth.uid());

-- Beleženje gledanja: jedan poziv po otvaranju lekcije
create or replace function public.track_lesson_view(p_lesson uuid)
returns void language plpgsql security definer
set search_path = public
as $$
begin
  if not public.is_member() then raise exception 'Nalog nije aktivan.'; end if;
  if not exists (select 1 from public.lessons where id = p_lesson and (is_published or public.is_admin())) then
    raise exception 'Edukacija ne postoji.';
  end if;
  insert into public.lesson_progress (user_id, lesson_id)
  values (auth.uid(), p_lesson)
  on conflict (user_id, lesson_id) do update
    set view_count = public.lesson_progress.view_count + 1,
        last_viewed_at = now();
  update public.profiles set last_seen_at = now() where id = auth.uid();
end $$;

-- Pozicija i završetak (ne broji novo gledanje)
create or replace function public.save_lesson_progress(p_lesson uuid, p_position int, p_completed boolean default null)
returns void language plpgsql security definer
set search_path = public
as $$
begin
  if not public.is_member() then raise exception 'Nalog nije aktivan.'; end if;
  if not exists (select 1 from public.lessons where id = p_lesson and (is_published or public.is_admin())) then
    raise exception 'Edukacija ne postoji.';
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

-- ---------------------------------------------------------------------
-- PRETRAGA EDUKACIJA (naziv, opis, kategorija, transkript; bez dijakritika)
-- ---------------------------------------------------------------------
create or replace function public.search_lessons(p_query text, p_category uuid default null)
returns setof public.lessons
language sql stable security invoker
set search_path = public, extensions
as $$
  with q as (
    select word from unnest(regexp_split_to_array(public.normalize_text(trim(coalesce(p_query, ''))), '\s+')) as word
    where char_length(word) >= 2
  )
  select l.*
  from public.lessons l
  left join public.categories c on c.id = l.category_id
  where (p_category is null or l.category_id = p_category)
    and not exists (
      select 1 from q
      where public.normalize_text(l.title || ' ' || l.description || ' ' || coalesce(c.name, '') || ' ' || l.transcript)
            not like '%' || q.word || '%'
    )
  order by
    (select count(*) from q where public.normalize_text(l.title) like '%' || q.word || '%') desc,
    l.published_at desc nulls last;
$$;

-- ---------------------------------------------------------------------
-- OBAVEŠTENJA
-- ---------------------------------------------------------------------
create table public.announcements (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(title) between 3 and 140),
  body       text not null default '' check (char_length(body) <= 4000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('lesson', 'announcement', 'account', 'forum')),
  title      text not null,
  body       text not null default '',
  link       text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

alter table public.announcements enable row level security;
alter table public.notifications enable row level security;

create policy "objave: članovi čitaju" on public.announcements
  for select to authenticated using (public.is_member());
create policy "objave: admin piše" on public.announcements
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "obaveštenja: svoja" on public.notifications
  for select to authenticated using (user_id = auth.uid());
create policy "obaveštenja: označi pročitano" on public.notifications
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "obaveštenja: obriši svoje" on public.notifications
  for delete to authenticated using (user_id = auth.uid());

create or replace function public.mark_notifications_read()
returns void language sql security definer
set search_path = public
as $$ update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null $$;

-- Nova objavljena edukacija → obaveštenje svim aktivnim članovima (jednom)
create or replace function public.notify_new_lesson()
returns trigger language plpgsql security definer
set search_path = public
as $$
begin
  if new.is_published and new.notified_at is null then
    insert into public.notifications (user_id, kind, title, body, link)
    select p.id, 'lesson', 'Nova edukacija: ' || new.title, left(new.description, 200),
           '/edukacije/' || new.slug
    from public.profiles p where p.status = 'active';
    update public.lessons set notified_at = now() where id = new.id;
  end if;
  return null;
end $$;

create trigger lessons_notify
  after insert or update of is_published on public.lessons
  for each row execute function public.notify_new_lesson();

create or replace function public.notify_announcement()
returns trigger language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, kind, title, body, link)
  select p.id, 'announcement', new.title, left(new.body, 300), '/dashboard'
  from public.profiles p where p.status = 'active';
  return null;
end $$;

create trigger announcements_notify
  after insert on public.announcements
  for each row execute function public.notify_announcement();

-- Odobren nalog → obaveštenje korisniku
create or replace function public.notify_account_approved()
returns trigger language plpgsql security definer
set search_path = public
as $$
begin
  if new.status = 'active' and old.status = 'pending' then
    insert into public.notifications (user_id, kind, title, body, link)
    values (new.id, 'account', 'Nalog je odobren', 'Dobrodošao u FinEdu Trade akademiju!', '/dashboard');
  end if;
  return null;
end $$;

create trigger profiles_notify_approved
  after update of status on public.profiles
  for each row execute function public.notify_account_approved();

-- ---------------------------------------------------------------------
-- COMMUNITY / FORUM
-- ---------------------------------------------------------------------
create table public.forum_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  slug        text not null unique,
  description text not null default '',
  sort_order  int not null default 0
);

create table public.forum_threads (
  id               uuid primary key default gen_random_uuid(),
  category_id      uuid not null references public.forum_categories (id) on delete restrict,
  author_id        uuid references public.profiles (id) on delete set null,
  title            text not null check (char_length(title) between 5 and 160),
  body             text not null check (char_length(body) between 1 and 10000),
  image_paths      text[] not null default '{}' check (cardinality(image_paths) <= 4),
  is_pinned        boolean not null default false,
  is_locked        boolean not null default false,
  reply_count      int not null default 0,
  like_count       int not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  last_activity_at timestamptz not null default now()
);
create index forum_threads_cat_idx on public.forum_threads (category_id, is_pinned desc, last_activity_at desc);
create index forum_threads_activity_idx on public.forum_threads (last_activity_at desc);

create table public.forum_posts (
  id          uuid primary key default gen_random_uuid(),
  thread_id   uuid not null references public.forum_threads (id) on delete cascade,
  parent_id   uuid references public.forum_posts (id) on delete cascade,
  author_id   uuid references public.profiles (id) on delete set null,
  body        text not null check (char_length(body) between 1 and 5000),
  image_paths text[] not null default '{}' check (cardinality(image_paths) <= 4),
  like_count  int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index forum_posts_thread_idx on public.forum_posts (thread_id, created_at);

create table public.forum_likes (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  thread_id  uuid references public.forum_threads (id) on delete cascade,
  post_id    uuid references public.forum_posts (id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((thread_id is null) <> (post_id is null))
);
create unique index forum_likes_thread_uq on public.forum_likes (user_id, thread_id) where thread_id is not null;
create unique index forum_likes_post_uq   on public.forum_likes (user_id, post_id)   where post_id is not null;

-- Brojači i aktivnost
create or replace function public.forum_post_counters()
returns trigger language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.forum_threads set reply_count = reply_count + 1, last_activity_at = now() where id = new.thread_id;
  elsif tg_op = 'DELETE' then
    update public.forum_threads set reply_count = greatest(reply_count - 1, 0) where id = old.thread_id;
  end if;
  return null;
end $$;
create trigger forum_posts_count after insert or delete on public.forum_posts
  for each row execute function public.forum_post_counters();

create or replace function public.forum_like_counters()
returns trigger language plpgsql security definer
set search_path = public
as $$
declare d int := case when tg_op = 'INSERT' then 1 else -1 end;
        r public.forum_likes := case when tg_op = 'INSERT' then new else old end;
begin
  if r.thread_id is not null then
    update public.forum_threads set like_count = greatest(like_count + d, 0) where id = r.thread_id;
  else
    update public.forum_posts set like_count = greatest(like_count + d, 0) where id = r.post_id;
  end if;
  return null;
end $$;
create trigger forum_likes_count after insert or delete on public.forum_likes
  for each row execute function public.forum_like_counters();

-- Članovi ne menjaju brojače, pin ni zaključavanje; autor ostaje isti
create or replace function public.guard_forum_thread()
returns trigger language plpgsql security definer
set search_path = public
as $$
begin
  -- Izmene koje prave druge funkcije baze (brojači) nisu izmene korisnika
  if pg_trigger_depth() > 1 then return new; end if;
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then
      new.author_id := auth.uid(); new.is_pinned := false; new.is_locked := false;
      new.reply_count := 0; new.like_count := 0;
    else
      if new.is_pinned is distinct from old.is_pinned or new.is_locked is distinct from old.is_locked
         or new.author_id is distinct from old.author_id or new.category_id is distinct from old.category_id then
        raise exception 'Nemaš dozvolu za ovu izmenu.';
      end if;
      new.reply_count := old.reply_count; new.like_count := old.like_count;
      new.updated_at := now();
    end if;
  end if;
  return new;
end $$;
create trigger forum_threads_guard before insert or update on public.forum_threads
  for each row execute function public.guard_forum_thread();

create or replace function public.guard_forum_post()
returns trigger language plpgsql security definer
set search_path = public
as $$
begin
  -- Izmene koje prave druge funkcije baze (brojači) nisu izmene korisnika
  if pg_trigger_depth() > 1 then return new; end if;
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then
      new.author_id := auth.uid(); new.like_count := 0;
      if exists (select 1 from public.forum_threads where id = new.thread_id and is_locked) then
        raise exception 'Tema je zaključana.';
      end if;
    else
      if new.author_id is distinct from old.author_id or new.thread_id is distinct from old.thread_id then
        raise exception 'Nemaš dozvolu za ovu izmenu.';
      end if;
      new.like_count := old.like_count; new.updated_at := now();
    end if;
  end if;
  if new.parent_id is not null and not exists
     (select 1 from public.forum_posts where id = new.parent_id and thread_id = new.thread_id) then
    raise exception 'Odgovor mora biti u istoj temi.';
  end if;
  return new;
end $$;
create trigger forum_posts_guard before insert or update on public.forum_posts
  for each row execute function public.guard_forum_post();

-- Obaveštenje autoru teme / komentara kad mu neko odgovori
create or replace function public.notify_forum_reply()
returns trigger language plpgsql security definer
set search_path = public
as $$
declare t public.forum_threads; parent_author uuid;
begin
  select * into t from public.forum_threads where id = new.thread_id;
  if new.parent_id is not null then
    select author_id into parent_author from public.forum_posts where id = new.parent_id;
  end if;
  insert into public.notifications (user_id, kind, title, body, link)
  select distinct u, 'forum', 'Novi odgovor: ' || t.title, left(new.body, 200), '/community/' || t.id
  from unnest(array[t.author_id, parent_author]) as u
  where u is not null and u <> coalesce(new.author_id, '00000000-0000-0000-0000-000000000000'::uuid);
  return null;
end $$;
create trigger forum_posts_notify after insert on public.forum_posts
  for each row execute function public.notify_forum_reply();

alter table public.forum_categories enable row level security;
alter table public.forum_threads    enable row level security;
alter table public.forum_posts      enable row level security;
alter table public.forum_likes      enable row level security;

create policy "forum kat: članovi čitaju" on public.forum_categories
  for select to authenticated using (public.is_member());
create policy "forum kat: admin piše" on public.forum_categories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "teme: članovi čitaju" on public.forum_threads
  for select to authenticated using (public.is_member());
create policy "teme: član otvara" on public.forum_threads
  for insert to authenticated with check (public.is_member() and author_id = auth.uid());
create policy "teme: autor ili admin menja" on public.forum_threads
  for update to authenticated using (public.is_member() and (author_id = auth.uid() or public.is_admin()));
create policy "teme: autor ili admin briše" on public.forum_threads
  for delete to authenticated using (public.is_member() and (author_id = auth.uid() or public.is_admin()));

create policy "odgovori: članovi čitaju" on public.forum_posts
  for select to authenticated using (public.is_member());
create policy "odgovori: član piše" on public.forum_posts
  for insert to authenticated with check (public.is_member() and author_id = auth.uid());
create policy "odgovori: autor ili admin menja" on public.forum_posts
  for update to authenticated using (public.is_member() and (author_id = auth.uid() or public.is_admin()));
create policy "odgovori: autor ili admin briše" on public.forum_posts
  for delete to authenticated using (public.is_member() and (author_id = auth.uid() or public.is_admin()));

create policy "lajkovi: članovi čitaju" on public.forum_likes
  for select to authenticated using (public.is_member());
create policy "lajkovi: svoj lajk" on public.forum_likes
  for insert to authenticated with check (public.is_member() and user_id = auth.uid());
create policy "lajkovi: ukloni svoj" on public.forum_likes
  for delete to authenticated using (user_id = auth.uid());

create or replace function public.search_forum(p_query text, p_category uuid default null)
returns setof public.forum_threads
language sql stable security invoker
set search_path = public, extensions
as $$
  with q as (
    select word from unnest(regexp_split_to_array(public.normalize_text(trim(coalesce(p_query, ''))), '\s+')) as word
    where char_length(word) >= 2
  )
  select t.* from public.forum_threads t
  where (p_category is null or t.category_id = p_category)
    and not exists (
      select 1 from q
      where public.normalize_text(t.title || ' ' || t.body || ' ' || coalesce(
              (select string_agg(p.body, ' ') from public.forum_posts p where p.thread_id = t.id), ''))
            not like '%' || q.word || '%')
  order by t.is_pinned desc, t.last_activity_at desc
  limit 100;
$$;

-- ---------------------------------------------------------------------
-- AI ASISTENT
-- ---------------------------------------------------------------------
create table public.ai_conversations (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  title      text not null default 'Novi razgovor',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ai_conversations_user_idx on public.ai_conversations (user_id, updated_at desc);

create table public.ai_messages (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  role            text not null check (role in ('user', 'assistant')),
  content         text not null,
  sources         jsonb not null default '[]'::jsonb,
  topic_lesson_id uuid references public.lessons (id) on delete set null,
  answered        boolean,
  created_at      timestamptz not null default now()
);
create index ai_messages_conv_idx on public.ai_messages (conversation_id, created_at);
create index ai_messages_user_day_idx on public.ai_messages (user_id, created_at) where role = 'user';

alter table public.ai_conversations enable row level security;
alter table public.ai_messages      enable row level security;

-- Upis ide samo preko servera (Edge Function) da niko ne bi mogao da "podmetne" odgovore.
create policy "ai razgovori: svoji" on public.ai_conversations
  for select to authenticated using (user_id = auth.uid());
create policy "ai razgovori: brisanje svojih" on public.ai_conversations
  for delete to authenticated using (user_id = auth.uid());
create policy "ai poruke: svoje" on public.ai_messages
  for select to authenticated using (user_id = auth.uid());

-- Vektorska pretraga — poziva je samo server (service_role)
create or replace function public.match_lesson_chunks(
  query_embedding extensions.vector(1536),
  match_count int default 8,
  min_similarity float default 0.3
)
returns table (
  chunk_id bigint, lesson_id uuid, lesson_title text, lesson_slug text,
  duration_sec int, start_sec int, end_sec int, content text, similarity float
)
language sql stable
set search_path = public, extensions
as $$
  select c.id, l.id, l.title, l.slug, l.duration_sec, c.start_sec, c.end_sec, c.content,
         1 - (c.embedding <=> query_embedding) as similarity
  from public.lesson_chunks c
  join public.lessons l on l.id = c.lesson_id and l.is_published
  where 1 - (c.embedding <=> query_embedding) >= min_similarity
  order by c.embedding <=> query_embedding
  limit least(greatest(match_count, 1), 20);
$$;

-- ---------------------------------------------------------------------
-- STATISTIKA ZA ADMINA
-- ---------------------------------------------------------------------
create or replace function public.admin_lesson_stats()
returns table (lesson_id uuid, title text, viewers bigint, views bigint, completed bigint, last_viewed timestamptz)
language plpgsql stable security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Samo za administratora.'; end if;
  return query
    select l.id, l.title,
           count(p.user_id), coalesce(sum(p.view_count), 0)::bigint,
           count(*) filter (where p.completed), max(p.last_viewed_at)
    from public.lessons l
    left join public.lesson_progress p on p.lesson_id = l.id
    group by l.id, l.title
    order by 4 desc, 2;
end $$;

create or replace function public.admin_ai_topics(p_days int default 30)
returns table (lesson_id uuid, title text, questions bigint, unanswered bigint)
language plpgsql stable security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Samo za administratora.'; end if;
  return query
    select m.topic_lesson_id, coalesce(l.title, '— bez odgovora u edukacijama —'),
           count(*), count(*) filter (where m.answered is false)
    from public.ai_messages m
    left join public.lessons l on l.id = m.topic_lesson_id
    where m.role = 'assistant' and m.created_at > now() - make_interval(days => greatest(p_days, 1))
    group by m.topic_lesson_id, l.title
    order by 3 desc
    limit 50;
end $$;

create or replace function public.admin_recent_questions(p_limit int default 50)
returns table (created_at timestamptz, full_name text, question text, answered boolean)
language plpgsql stable security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Samo za administratora.'; end if;
  return query
    select q.created_at, p.full_name, q.content,
           (select a.answered from public.ai_messages a
             where a.conversation_id = q.conversation_id and a.role = 'assistant' and a.id > q.id
             order by a.id limit 1)
    from public.ai_messages q
    join public.profiles p on p.id = q.user_id
    where q.role = 'user'
    order by q.created_at desc
    limit least(greatest(p_limit, 1), 200);
end $$;

create or replace function public.admin_overview()
returns json language plpgsql stable security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Samo za administratora.'; end if;
  return json_build_object(
    'members_active',  (select count(*) from public.profiles where status = 'active'),
    'members_pending', (select count(*) from public.profiles where status = 'pending'),
    'members_blocked', (select count(*) from public.profiles where status = 'blocked'),
    'lessons_published', (select count(*) from public.lessons where is_published),
    'lessons_draft',   (select count(*) from public.lessons where not is_published),
    'lessons_unindexed', (select count(*) from public.lessons where index_status in ('pending', 'error')),
    'views_7d',        (select count(*) from public.lesson_progress where last_viewed_at > now() - interval '7 days'),
    'ai_questions_7d', (select count(*) from public.ai_messages where role = 'user' and created_at > now() - interval '7 days'),
    'forum_threads',   (select count(*) from public.forum_threads),
    'forum_posts_7d',  (select count(*) from public.forum_posts where created_at > now() - interval '7 days')
  );
end $$;

-- ---------------------------------------------------------------------
-- PRAVA IZVRŠAVANJA FUNKCIJA
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on function public.is_admin(), public.is_member(), public.normalize_text(text),
  public.track_lesson_view(uuid), public.save_lesson_progress(uuid, int, boolean),
  public.search_lessons(text, uuid), public.search_forum(text, uuid),
  public.mark_notifications_read(), public.admin_lesson_stats(), public.admin_ai_topics(int),
  public.admin_recent_questions(int), public.admin_overview()
  to authenticated;
revoke execute on function public.match_lesson_chunks(extensions.vector, int, float) from authenticated;
grant execute on function public.match_lesson_chunks(extensions.vector, int, float) to service_role;
grant execute on all functions in schema public to service_role;
-- Trigger funkcije pokreće baza; is_* koristi RLS
grant execute on function public.is_admin(), public.is_member() to anon;
