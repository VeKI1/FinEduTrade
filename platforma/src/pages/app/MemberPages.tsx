import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { errMsg, supabase } from '../../lib/supabase';
import { useAuth, useMe } from '../../lib/auth';
import { loadProgressMap, loadSections, useCategories } from '../../lib/data';
import { LESSON_LIST_FIELDS, type LessonListItem, type Notification, type Progress as P, type SectionState } from '../../lib/types';
import { ago, date, plural } from '../../lib/format';
import { LessonCard } from '../../components/LessonCard';
import { Alert, Avatar, Empty, Progress, Spinner, useToast } from '../../components/ui';
import { IconBell, IconBookmark, IconCheck, IconGrid, IconLock } from '../../components/icons';
import { useNotifications } from '../../components/Layout';
import Library from './Library';

export function Categories() {
  const { categories, loading } = useCategories();
  const [counts, setCounts] = useState<Map<string, { total: number; done: number }>>(new Map());
  const [sections, setSections] = useState<Map<string, SectionState>>(new Map());
  useEffect(() => {
    loadSections().then(setSections);
    (async () => {
      const [{ data }, progress] = await Promise.all([
        supabase.from('lessons').select('id, category_id').eq('is_published', true), loadProgressMap(),
      ]);
      const m = new Map<string, { total: number; done: number }>();
      for (const l of (data ?? []) as { id: string; category_id: string | null }[]) {
        if (!l.category_id) continue;
        const c = m.get(l.category_id) ?? { total: 0, done: 0 };
        c.total++; if (progress.get(l.id)?.completed) c.done++;
        m.set(l.category_id, c);
      }
      setCounts(m);
    })();
  }, []);
  if (loading) return <div className="center-screen"><Spinner /></div>;
  return (
    <div className="page">
      <div className="page-head"><div><span className="kicker">Sekcije</span><h1 style={{ marginTop: 6 }}>Program po sekcijama</h1>
        <p>Sekcije idu redom: sledeća se otključava kad završiš sve videe iz prethodne.</p></div></div>
      {counts.size === 0 ? <div className="card"><Empty icon={<IconGrid />} title="Još nema sekcija sa videima" /></div> : (
        <div className="grid grid-cards stagger">
          {categories.filter((c) => (counts.get(c.id)?.total ?? 0) > 0).map((c, i) => {
            const n = counts.get(c.id) ?? { total: 0, done: 0 };
            const locked = sections.get(c.id)?.unlocked === false;
            const done = n.total > 0 && n.done >= n.total;
            return (
              <Link key={c.id} to={`/kategorije/${c.slug}`} className="card card-link stack" style={{ gap: 10, opacity: locked ? 0.6 : 1 }}>
                <span className="spread"><span className="mono green small">{String(i + 1).padStart(2, '0')}</span>
                  {locked ? <span className="badge"><IconLock width={12} height={12} />Zaključano</span>
                    : done ? <span className="badge badge-green"><IconCheck width={12} height={12} />Završeno</span> : null}</span>
                <h3 style={{ fontSize: 17 }}>{c.name}</h3>
                <p className="muted small grow">{c.description}</p>
                <div className="spread dim small"><span>{n.total} {plural(n.total, 'video', 'videa', 'videa')}</span>{n.total > 0 && <span><strong className={n.done ? 'green' : ''}>{Math.round((n.done / n.total) * 100)}%</strong> · {n.done}/{n.total}</span>}</div>
                <Progress value={n.total ? (n.done / n.total) * 100 : 0} label={`Završeno u kategoriji ${c.name}`} />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function CategoryPage() {
  const { slug } = useParams();
  const { categories, loading } = useCategories();
  if (loading) return <div className="center-screen"><Spinner /></div>;
  const c = categories.find((x) => x.slug === slug);
  if (!c) return <div className="card"><Empty title="Kategorija ne postoji"><Link to="/kategorije" className="btn" style={{ marginTop: 12 }}>Sve kategorije</Link></Empty></div>;
  return <Library key={c.id} fixedCategory={c.id} />;
}

export function Saved() {
  const { byId } = useCategories();
  const [items, setItems] = useState<LessonListItem[] | null>(null);
  const [progress, setProgress] = useState<Map<string, P>>(new Map());
  useEffect(() => {
    loadProgressMap().then(setProgress);
    supabase.from('saved_lessons').select(`created_at, lessons(${LESSON_LIST_FIELDS})`).order('created_at', { ascending: false })
      .then(({ data }) => setItems(((data ?? []) as unknown as { lessons: LessonListItem | null }[]).map((r) => r.lessons).filter((l): l is LessonListItem => !!l)));
  }, []);
  return (
    <div className="page">
      <div className="page-head"><div><span className="kicker">Sačuvano</span><h1 style={{ marginTop: 6 }}>Sačuvane lekcije</h1>
        <p>Lekcije kojima želiš da se vratiš.</p></div></div>
      {items === null ? <div className="center-screen"><Spinner /></div> : items.length === 0 ? (
        <div className="card"><Empty icon={<IconBookmark />} title="Još ništa nisi sačuvao">Na stranici edukacije klikni „Sačuvaj“.
          <div style={{ marginTop: 14 }}><Link to="/edukacije" className="btn">Pregledaj edukacije</Link></div></Empty></div>
      ) : (
        <div className="grid grid-cards stagger">
          {items.map((l) => <LessonCard key={l.id} lesson={l} category={byId.get(l.category_id ?? '')} progress={progress.get(l.id)} />)}
        </div>
      )}
    </div>
  );
}

export function Notifications() {
  const [all, setAll] = useState<Notification[] | null>(null);
  const { markAll } = useNotifications();
  useEffect(() => {
    supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100).then(({ data }) => setAll((data as Notification[]) ?? []));
  }, []);
  return (
    <div className="page">
      <div className="page-head">
        <div><span className="kicker">Obaveštenja</span><h1 style={{ marginTop: 6 }}>Sva obaveštenja</h1></div>
        <button className="btn" onClick={async () => { await markAll(); setAll((l) => l?.map((n) => ({ ...n, read_at: n.read_at ?? 'x' })) ?? null); }}>Označi sve kao pročitano</button>
      </div>
      {all === null ? <Spinner /> : all.length === 0 ? <div className="card"><Empty icon={<IconBell />} title="Još nema obaveštenja" /></div> : (
        <div className="card" style={{ padding: 8 }}>
          {all.map((n) => (
            <Link key={n.id} to={n.link || '/dashboard'} className={`notice ${n.read_at ? '' : 'unread'}`}>
              <span className="dot" style={{ marginTop: 7, opacity: n.read_at ? 0 : 1 }} />
              <span className="grow"><span style={{ fontWeight: 600, display: 'block' }}>{n.title}</span>
                {n.body && <span className="muted small" style={{ display: 'block', whiteSpace: 'pre-wrap' }}>{n.body}</span>}
                <span className="dim tiny">{ago(n.created_at)}</span></span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function Profile() {
  const me = useMe();
  const { refresh, signOut, session } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [pwErr, setPwErr] = useState('');
  const [stats, setStats] = useState<{ done: number; started: number } | null>(null);
  useEffect(() => {
    loadProgressMap().then((m) => setStats({ done: [...m.values()].filter((p) => p.completed).length, started: m.size }));
  }, []);

  async function saveProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const full_name = String(f.get('full_name')).trim().slice(0, 80), bio = String(f.get('bio')).trim().slice(0, 500);
    if (full_name.length < 2) return toast('Unesi ime i prezime.', 'error');
    setBusy(true);
    const { error } = await supabase.from('profiles').update({ full_name, bio }).eq('id', me.id);
    setBusy(false);
    if (error) return toast(errMsg(error), 'error');
    await refresh(); toast('Profil sačuvan');
  }
  async function changePw(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form);
    const pw = String(f.get('pw')), pw2 = String(f.get('pw2'));
    if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return setPwErr('Najmanje 8 karaktera, bar jedno slovo i jedan broj.');
    if (pw !== pw2) return setPwErr('Lozinke se ne poklapaju.');
    setPwErr('');
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) return setPwErr(errMsg(error));
    form.reset(); toast('Lozinka promenjena');
  }

  return (
    <div className="page stack-lg" style={{ maxWidth: 820 }}>
      <div className="card card-lg row row-wrap" style={{ gap: 18 }}>
        <Avatar name={me.full_name || me.email} size="lg" />
        <div className="grow">
          <h1 style={{ fontSize: 24 }}>{me.full_name || 'Član'}</h1>
          <p className="muted small">{session?.user.email} · {me.role === 'admin' ? 'Administrator' : 'Klijent'} · član od {date(me.created_at)}</p>
        </div>
        {stats && <div className="row" style={{ gap: 24 }}>
          <div className="stat"><span className="stat-value">{stats.started}</span><span className="stat-label">započeto</span></div>
          <div className="stat"><span className="stat-value green">{stats.done}</span><span className="stat-label">završeno</span></div>
        </div>}
      </div>

      <form className="card card-lg form" onSubmit={saveProfile}>
        <h2>Lični podaci</h2>
        <label className="field"><span>Ime i prezime</span><input className="input" name="full_name" defaultValue={me.full_name} maxLength={80} required /></label>
        <label className="field"><span>O meni <span className="dim">(vidljivo članovima u Community delu)</span></span>
          <textarea className="textarea" name="bio" defaultValue={me.bio} maxLength={500} placeholder="Npr. trejdujem Forex 2 godine, fokus na EUR/USD." /></label>
        <label className="field"><span>Email</span><input className="input" value={session?.user.email ?? ''} disabled readOnly /></label>
        <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={busy}>{busy ? 'Čuvam…' : 'Sačuvaj izmene'}</button>
      </form>

      <form className="card card-lg form" onSubmit={changePw}>
        <h2>Promena lozinke</h2>
        {pwErr && <Alert>{pwErr}</Alert>}
        <div className="form-row">
          <label className="field"><span>Nova lozinka</span><input className="input" name="pw" type="password" autoComplete="new-password" required /></label>
          <label className="field"><span>Ponovi lozinku</span><input className="input" name="pw2" type="password" autoComplete="new-password" required /></label>
        </div>
        <button className="btn" style={{ alignSelf: 'flex-start' }}>Promeni lozinku</button>
      </form>

      <div className="card card-lg spread">
        <div><h2>Odjava</h2><p className="muted small">Odjavi se sa ovog uređaja.</p></div>
        <button className="btn btn-danger" onClick={signOut}>Odjavi se</button>
      </div>
    </div>
  );
}
