-- =====================================================================
-- Privatni bucket za slike i grafikone na forumu + početne kategorije
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('forum-images', 'forum-images', false, 5242880,
        array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Putanja je uvek: <id korisnika>/<ime fajla>
create policy "forum slike: članovi gledaju"
  on storage.objects for select to authenticated
  using (bucket_id = 'forum-images' and public.is_member());

create policy "forum slike: član postavlja u svoj folder"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'forum-images' and public.is_member()
              and (storage.foldername(name))[1] = auth.uid()::text);

create policy "forum slike: autor ili admin briše"
  on storage.objects for delete to authenticated
  using (bucket_id = 'forum-images'
         and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- Kategorije edukacija (možeš ih menjati u Admin panelu)
insert into public.categories (name, slug, description, sort_order) values
  ('Osnove tradinga',      'osnove-tradinga',     'Prvi koraci: kako tržište funkcioniše i kako da kreneš.', 10),
  ('Forex',                'forex',               'Valutni parovi, sesije i specifičnosti Forex tržišta.',   20),
  ('Šta je lot?',          'sta-je-lot',          'Veličina pozicije: standardni, mini i mikro lot.',        30),
  ('Pip i spread',         'pip-i-spread',        'Kako se meri pomeranje cene i koliko košta ulazak.',      40),
  ('Leverage',             'leverage',            'Poluga i margina: prednosti i rizici.',                   50),
  ('Stop Loss i Take Profit', 'stop-loss-i-take-profit', 'Kako da zaštitiš kapital i zaključaš profit.',     60),
  ('Risk Management',      'risk-management',     'Upravljanje rizikom i veličinom pozicije.',               70),
  ('Tehnička analiza',     'tehnicka-analiza',    'Grafikoni, trendovi i indikatori.',                       80),
  ('Support i Resistance', 'support-i-resistance', 'Nivoi podrške i otpora i kako ih crtati.',               90),
  ('Candlestick obrasci',  'candlestick-obrasci', 'Japanske sveće i obrasci preokreta i nastavka.',         100),
  ('Trading strategije',   'trading-strategije',  'Konkretne strategije korak po korak.',                   110),
  ('Napredne edukacije',   'napredne-edukacije',  'Za trejdere sa iskustvom.',                              120),
  ('Psihologija tradinga', 'psihologija-tradinga', 'Disciplina, emocije i navike uspešnog trejdera.',       130)
on conflict (slug) do nothing;

insert into public.forum_categories (name, slug, description, sort_order) values
  ('Forex diskusije',     'forex-diskusije',     'Sve o valutnim parovima.',                 10),
  ('Trading strategije',  'trading-strategije',  'Delite i testirajte strategije.',          20),
  ('Analize tržišta',     'analize-trzista',     'Vaše analize i pogled na tržište.',        30),
  ('Pitanja početnika',   'pitanja-pocetnika',   'Nema glupih pitanja.',                     40),
  ('Tehnička analiza',    'tehnicka-analiza',    'Grafikoni, indikatori, obrasci.',          50),
  ('Opšta diskusija',     'opsta-diskusija',     'Sve ostalo.',                              60)
on conflict (slug) do nothing;
