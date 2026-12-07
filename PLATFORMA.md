# FinEdu Trade — platforma za članove

Javni sajt (Početna, Usluge, Tržišta, O meni, Edukacija, Kontakt) ostaje kakav je bio.
Na njega je dodata **privatna akademija** na adresi `/app/`:

- registracija, prijava, zaboravljena lozinka, odjava, profil
- uloge: **administrator**, **klijent**, **gost** (neprijavljen); nove naloge odobrava admin
- dashboard, biblioteka video edukacija, kategorije, pretraga, sačuvano, napredak
- **AI asistent** koji odgovara samo iz transkripata i vodi na tačan minut snimka
- Community forum sa slikama, lajkovima i moderacijom
- Admin panel: edukacije, kategorije, korisnici, forum, obaveštenja, statistika

## Kako je napravljeno

| Deo | Gde je | Šta radi |
|---|---|---|
| Javni sajt | `index.html` (koren) | Kao i ranije. „Prijava“ i „Otvori nalog“ sada vode na platformu. |
| Platforma (izvorni kod) | `platforma/` | React + TypeScript (Vite). |
| Platforma (gotov build) | `app/` | Ono što GitHub Pages služi na `/app/`. |
| Baza i pravila pristupa | `supabase/migrations/` | Tabele, uloge i Row Level Security pravila. |
| Serverske funkcije | `supabase/functions/` | AI asistent, indeksiranje, potpisani video linkovi, brisanje naloga. |
| Testovi | `supabase/tests/` | Testovi pravila pristupa i parsiranja transkripta. |

**Bezbednost:** GitHub Pages služi samo statičke fajlove. Zato tajni ključevi (OpenAI, Bunny, Supabase
service_role) postoje **samo** u Supabase Edge Functions. Na sajtu je jedino javni `anon` ključ, a pristup
podacima štite pravila u bazi: ni direktan zahtev ka bazi ne vraća privatni sadržaj korisniku koji nije
odobren ili je blokiran.

---

## Podešavanje (jednom, ~45 minuta)

Ništa od ovoga ne zahteva programiranje. Ključeve **nikad** ne šalji u chat i ne upisuj u fajlove na GitHub-u,
osim javnog `anon` ključa u koraku 6.

### 1. Supabase projekat

1. Napravi nalog na [supabase.com](https://supabase.com) → **New project**. Region: **Central EU (Frankfurt)**.
2. Sačuvaj lozinku baze na sigurno mesto.
3. **SQL Editor → New query**: nalepi ceo sadržaj fajla
   `supabase/migrations/20261207000001_platforma.sql` → **Run**.
4. Isto za `supabase/migrations/20261207000002_storage_i_kategorije.sql`.
   (Ovaj fajl pravi i 13 kategorija edukacija i 6 kategorija foruma iz specifikacije.)
5. Isto za `supabase/migrations/20261207000003_dozvole.sql` (dozvole za Data API; novi Supabase projekti ih ne daju sami).

### 2. Podešavanje prijave (Authentication)

U Supabase-u: **Authentication → URL Configuration**

- **Site URL:** `https://veki1.github.io/FinEduTrade/app/`
- **Redirect URLs:** dodaj `https://veki1.github.io/FinEduTrade/app/**`
  (kad pređeš na svoj domen, dodaj i `https://tvoj-domen.rs/app/**`)

**Authentication → Providers → Email:** uključeno, „Confirm email“ uključeno.

**Emailovi:** ugrađeni Supabase email ima mali broj poruka na sat i služi samo za testiranje.
Za prave klijente u **Authentication → SMTP Settings** poveži servis za slanje emailova (npr. Resend ili Brevo).
U **Email Templates** možeš prevesti poruke na srpski.

### 3. Bunny Stream (privatni video)

1. Na [bunny.net](https://bunny.net) → **Stream → Add Video Library**.
2. U biblioteci → **Security**: uključi **Embed view token authentication**.
   Po želji u „Allowed referrers“ dodaj `veki1.github.io` (i svoj domen).
3. Zapiši **Library ID** (u API sekciji biblioteke) i **Token Authentication Key** (Security).
4. Kad otpremiš video, njegov **Video ID** upisuješ u Admin panelu pri dodavanju edukacije.

### 4. OpenAI ključ

1. Na [platform.openai.com](https://platform.openai.com) → **API keys → Create new secret key**.
2. U **Billing** dodaj kredit i postavi mesečni limit potrošnje.

### 5. Serverske funkcije (Edge Functions)

Potreban je računar sa instaliranim [Node.js](https://nodejs.org). U terminalu, u folderu ovog repozitorijuma:

```bash
npx supabase login
npx supabase link --project-ref TVOJ_PROJECT_REF        # Supabase → Project Settings → General → Reference ID
npx supabase functions deploy ai-chat index-lesson video-url admin-users

npx supabase secrets set \
  OPENAI_API_KEY=sk-... \
  BUNNY_LIBRARY_ID=123456 \
  BUNNY_TOKEN_KEY=tvoj-bunny-token-kljuc \
  ALLOWED_ORIGINS=https://veki1.github.io
```

Opcione postavke (sve imaju razumne podrazumevane vrednosti):

| Ključ | Podrazumevano | Značenje |
|---|---|---|
| `AI_DAILY_LIMIT` | `40` | Broj AI pitanja po klijentu dnevno (admin nema limit) |
| `AI_PER_MINUTE` | `6` | Zaštita od zasipanja pitanjima |
| `AI_MIN_SIMILARITY` | `0.3` | Koliko deo transkripta mora da liči na pitanje da bi se koristio. Veće = strožije, ali češće „nemam informacija“ |
| `OPENAI_CHAT_MODEL` | `gpt-4o-mini` | Model za odgovore |
| `OPENAI_EMBED_MODEL` | `text-embedding-3-small` | Model za pretragu (mora davati 1536 dimenzija) |

### 6. Povezivanje sajta sa bazom

U Supabase-u: **Project Settings → API** → kopiraj **Project URL** i **anon public** ključ.

Na GitHub-u otvori fajl `app/config.js` → ikonica olovke → popuni:

```js
window.FINEDU_CONFIG = {
  supabaseUrl: 'https://xxxxxxxx.supabase.co',
  supabaseAnonKey: 'eyJhbGciOi...',
};
```

**Commit changes.** Za minut-dva platforma radi na `https://veki1.github.io/FinEduTrade/app/`.

### 7. Prvi administrator

1. Otvori `/app/`, klikni **Otvori nalog** i registruj se svojim emailom. Potvrdi email.
2. U Supabase **SQL Editor** pokreni (sa svojim emailom):

```sql
update public.profiles set role = 'admin', status = 'active' where email = 'tvoj@email.rs';
```

3. Prijavi se: u meniju se pojavljuje **Admin Panel**. Ostale naloge odobravaš odatle.

---

## Svakodnevni rad

### Nova edukacija

Admin Panel → Edukacije → **Nova edukacija**: naslov, kategorija, opis, Bunny Video ID, trajanje,
vremenske oznake i transkript, pa označi **Objavljeno**.

Posle čuvanja, transkript se **automatski indeksira** i AI asistent ga odmah koristi. Pri prvoj objavi svi aktivni
članovi dobijaju obaveštenje.

**Vremenske oznake važnih tema** (jedna po redu):

```
00:00 Uvod
04:15 Šta je lot
07:50 Primer na grafikonu
```

**Transkript** može biti u bilo kom od ovih oblika (možeš i da učitaš `.vtt`/`.srt` fajl):

- titlovi iz Bunny-ja ili YouTube-a (`.vtt`, `.srt`)
- tekst sa oznakama: `[04:15] Lot predstavlja jedinicu…`
- običan tekst bez oznaka. Tada se vreme procenjuje po dužini videa, pa je „preporučeni deo“ manje precizan.

Što su vremenske oznake preciznije, to AI tačnije pokazuje „PREPORUČENI DEO: 04:15 – 07:50“.

### AI asistent

- Odgovara **samo** na osnovu transkripata. Ako odgovor ne postoji, kaže da nema dovoljno informacija.
- Uz odgovor prikazuje edukaciju, trajanje videa i preporučeni deo, sa dugmetom **POGLEDAJ EDUKACIJU** koje
  otvara video na tom minutu.
- Pamti tok razgovora i razume različite formulacije istog pitanja.
- Admin Panel → **AI statistika** pokazuje najtraženije teme i pitanja na koja edukacije još nemaju odgovor.
  Ta lista je dobar spisak tema za sledeće snimke.

### Korisnici

Admin Panel → Korisnici: **Odobri**, **Blokiraj** / **Odblokiraj**, **Učini adminom**, **Ukloni** (trajno briše
nalog i sve njegove podatke). Blokirani korisnik odmah gubi pristup, i u aplikaciji i u bazi.

---

## Izmene koda platforme

```bash
cd platforma
npm install
npm run dev        # lokalni pregled
npm run build      # proverava tipove, pravi build i kopira ga u ../app (popunjen app/config.js se čuva)
```

Posle `npm run build` commit-uj i `platforma/` i `app/`.

## Testovi

- `supabase/tests/run_local.sh`: pravila pristupa na čistom Postgresu (45 provera: uloge, blokiranje,
  forum, obaveštenja, vektorska pretraga…).
- `node --experimental-strip-types supabase/tests/transcript.test.ts`: parsiranje transkripta.

Platforma je pre objave testirana i kroz pravi pregledač (37 scenarija, desktop i mobilni) na lokalnom
Supabase serveru za prijavu, PostgREST-u i Edge funkcijama, sa probnim OpenAI serverom.
