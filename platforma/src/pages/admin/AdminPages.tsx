import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { callFunction, errMsg, supabase } from '../../lib/supabase';
import { useMe } from '../../lib/auth';
import { invalidateCategories } from '../../lib/data';
import { ago, date, slugify } from '../../lib/format';
import type { Category, ForumCategory, Profile, Thread } from '../../lib/types';
import { Alert, Avatar, Confirm, Empty, Spinner, useToast } from '../../components/ui';
import { IconUsers } from '../../components/icons';

/* ── Okvir admin panela ───────────────────────────── */
const TABS = [['/admin', 'Pregled'], ['/admin/edukacije', 'Edukacije'], ['/admin/kategorije', 'Sekcije'], ['/admin/korisnici', 'Korisnici'],
  ['/admin/forum', 'Forum'], ['/admin/obavestenja', 'Obaveštenja'], ['/admin/ai', 'AI statistika']] as const;

export function AdminLayout() {
  return (
    <div className="page">
      <div className="page-head" style={{ marginBottom: 12 }}>
        <div><span className="kicker">Admin panel</span><h1 style={{ marginTop: 6 }}>Upravljanje akademijom</h1></div>
      </div>
      <nav className="tabs" aria-label="Admin sekcije">
        {TABS.map(([to, label]) => <NavLink key={to} to={to} end={to === '/admin'} className={({ isActive }) => (isActive ? 'active' : '')}>{label}</NavLink>)}
      </nav>
      <Outlet />
    </div>
  );
}

/* ── Pregled ──────────────────────────────────────── */
interface Overview { members_active: number; members_pending: number; members_blocked: number; lessons_published: number; lessons_draft: number;
  lessons_unindexed: number; views_7d: number; ai_questions_7d: number; forum_threads: number; forum_posts_7d: number }
interface LessonStat { lesson_id: string; title: string; viewers: number; views: number; completed: number; last_viewed: string | null }

export function AdminHome() {
  const [o, setO] = useState<Overview | null>(null);
  const [stats, setStats] = useState<LessonStat[]>([]);
  const [err, setErr] = useState('');
  useEffect(() => {
    supabase.rpc('admin_overview').then(({ data, error }) => (error ? setErr(errMsg(error)) : setO(data as Overview)));
    supabase.rpc('admin_lesson_stats').then(({ data }) => setStats((data as LessonStat[]) ?? []));
  }, []);
  if (err) return <Alert>{err}</Alert>;
  if (!o) return <Spinner />;
  const tiles: [number, string, string?][] = [
    [o.members_active, 'Aktivnih članova'], [o.members_pending, 'Čeka odobrenje', '/admin/korisnici'], [o.lessons_published, 'Objavljenih edukacija'],
    [o.lessons_draft, 'Nacrta'], [o.views_7d, 'Gledanja (7 dana)'], [o.ai_questions_7d, 'AI pitanja (7 dana)'],
    [o.forum_threads, 'Diskusija na forumu'], [o.forum_posts_7d, 'Odgovora (7 dana)'],
  ];
  return (
    <div className="stack-lg">
      {o.members_pending > 0 && <Alert kind="warn"><strong>{o.members_pending}</strong> {o.members_pending === 1 ? 'nalog čeka' : 'naloga čeka'} odobrenje. <Link to="/admin/korisnici" className="green">Pregledaj →</Link></Alert>}
      {o.lessons_unindexed > 0 && <Alert kind="warn"><strong>{o.lessons_unindexed}</strong> edukacija nije indeksirano za AI. <Link to="/admin/edukacije" className="green">Edukacije →</Link></Alert>}
      <div className="grid grid-stats stagger">
        {tiles.map(([v, label, to]) => {
          const inner = <><span className="stat-value">{v}</span><span className="stat-label">{label}</span></>;
          return to ? <Link key={label} to={to} className="card card-link stat">{inner}</Link> : <div key={label} className="card stat">{inner}</div>;
        })}
      </div>
      <section className="stack">
        <h2>Statistika gledanja edukacija</h2>
        {stats.length === 0 ? <div className="card"><Empty title="Još nema podataka" /></div> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Edukacija</th><th>Gledalaca</th><th>Gledanja</th><th>Završilo</th><th>Poslednje gledanje</th></tr></thead>
            <tbody>{stats.map((s) => (
              <tr key={s.lesson_id}><td style={{ fontWeight: 600 }}>{s.title}</td><td className="mono">{s.viewers}</td><td className="mono">{s.views}</td>
                <td className="mono">{s.completed}{s.viewers > 0 && <span className="dim"> ({Math.round((s.completed / s.viewers) * 100)}%)</span>}</td>
                <td className="dim small">{s.last_viewed ? ago(s.last_viewed) : '—'}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}

/* ── Korisnici ────────────────────────────────────── */
type UF = 'pending' | 'active' | 'blocked' | 'all';
export function AdminUsers() {
  const me = useMe();
  const toast = useToast();
  const [filter, setFilter] = useState<UF>('pending');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Profile[] | null>(null);
  const [confirm, setConfirm] = useState<null | { title: string; text: string; danger?: boolean; label: string; run: () => Promise<void> }>(null);
  const load = useCallback(async () => {
    let query = supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(500);
    if (filter !== 'all') query = query.eq('status', filter);
    const { data } = await query; setRows((data as Profile[]) ?? []);
  }, [filter]);
  useEffect(() => { setRows(null); load(); }, [load]);

  const update = async (p: Profile, patch: Partial<Profile>, msg: string) => {
    const { error } = await supabase.from('profiles').update(patch).eq('id', p.id);
    if (error) return toast(errMsg(error), 'error');
    toast(msg); load();
  };
  const remove = (p: Profile) => setConfirm({
    title: 'Trajno ukloniti nalog?', danger: true, label: 'Ukloni nalog',
    text: `Nalog ${p.email} biće trajno obrisan, zajedno sa napretkom, sačuvanim lekcijama, AI razgovorima i slikama na forumu. Ovo se ne može poništiti.`,
    run: async () => { try { await callFunction('admin-users', { action: 'delete', user_id: p.id }); toast('Nalog uklonjen'); load(); } catch (e) { toast((e as Error).message, 'error'); } },
  });
  const shown = (rows ?? []).filter((p) => `${p.full_name} ${p.email}`.toLowerCase().includes(q.toLowerCase()));
  const STATUS: Record<string, [string, string]> = { pending: ['Na čekanju', 'badge-amber'], active: ['Aktivan', 'badge-green'], blocked: ['Blokiran', 'badge-red'] };

  return (
    <div className="stack">
      <div className="spread">
        <div className="chips" role="group" aria-label="Status naloga">
          {([['pending', 'Na čekanju'], ['active', 'Aktivni'], ['blocked', 'Blokirani'], ['all', 'Svi']] as [UF, string][]).map(([k, l]) =>
            <button key={k} className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}
        </div>
        <input className="input" style={{ maxWidth: 300 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ime ili email" aria-label="Pretraži korisnike" />
      </div>
      {rows === null ? <Spinner /> : shown.length === 0 ? <div className="card"><Empty icon={<IconUsers />} title="Nema korisnika u ovoj grupi" /></div> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Korisnik</th><th>Status</th><th>Uloga</th><th>Registrovan</th><th>Poslednja aktivnost</th><th><span className="sr-only">Akcije</span></th></tr></thead>
          <tbody>{shown.map((p) => (
            <tr key={p.id}>
              <td><div className="row"><Avatar name={p.full_name || p.email} size="sm" /><div><div style={{ fontWeight: 600 }}>{p.full_name || '—'}</div><div className="dim small">{p.email}</div></div></div></td>
              <td><span className={`badge ${STATUS[p.status][1]}`}>{STATUS[p.status][0]}</span></td>
              <td>{p.role === 'admin' ? 'Administrator' : 'Klijent'}</td>
              <td className="dim small">{date(p.created_at)}</td>
              <td className="dim small">{p.last_seen_at ? ago(p.last_seen_at) : '—'}</td>
              <td>{p.id === me.id ? <span className="dim small">To si ti</span> : (
                <div className="row" style={{ gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                  {p.status !== 'active' && <button className="btn btn-sm btn-primary" onClick={() => update(p, { status: 'active' }, p.status === 'pending' ? 'Nalog odobren' : 'Nalog odblokiran')}>{p.status === 'pending' ? 'Odobri' : 'Odblokiraj'}</button>}
                  {p.status !== 'blocked' && <button className="btn btn-sm" onClick={() => update(p, { status: 'blocked' }, 'Nalog blokiran')}>Blokiraj</button>}
                  {p.status === 'active' && <button className="btn btn-sm" onClick={() => setConfirm({
                    title: p.role === 'admin' ? 'Ukloniti admin prava?' : 'Dati admin prava?', label: 'Potvrdi',
                    text: p.role === 'admin' ? `${p.full_name} postaje klijent.` : `${p.full_name} će imati potpunu kontrolu nad platformom.`,
                    run: () => update(p, { role: p.role === 'admin' ? 'client' : 'admin' }, 'Uloga promenjena'),
                  })}>{p.role === 'admin' ? 'Učini klijentom' : 'Učini adminom'}</button>}
                  {p.role !== 'admin' && <button className="btn btn-sm btn-danger" onClick={() => remove(p)}>Ukloni</button>}
                </div>
              )}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {confirm && <Confirm title={confirm.title} text={confirm.text} danger={confirm.danger} confirmLabel={confirm.label} onConfirm={confirm.run} onClose={() => setConfirm(null)} />}
    </div>
  );
}

/* ── Kategorije (edukacija i foruma) ──────────────── */
function CategoryManager({ table, title, onChange }: { table: 'categories' | 'forum_categories'; title: string; onChange?: () => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<(Category | ForumCategory)[] | null>(null);
  const [edit, setEdit] = useState<Partial<Category> | null>(null);
  const [del, setDel] = useState<Category | ForumCategory | null>(null);
  const load = useCallback(() => supabase.from(table).select('*').order('sort_order').then(({ data }) => setRows((data as Category[]) ?? [])), [table]);
  useEffect(() => { load(); }, [load]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!edit) return;
    const row = { name: (edit.name ?? '').trim(), slug: slugify(edit.slug || edit.name || ''), description: (edit.description ?? '').trim(), sort_order: Number(edit.sort_order) || 0 };
    if (row.name.length < 2) return toast('Naziv je obavezan.', 'error');
    const { error } = edit.id ? await supabase.from(table).update(row).eq('id', edit.id) : await supabase.from(table).insert(row);
    if (error) return toast(errMsg(error), 'error');
    toast('Sačuvano'); setEdit(null); load(); onChange?.();
  };

  return (
    <section className="stack">
      <div className="spread"><h2>{title}</h2><button className="btn btn-sm btn-primary" onClick={() => setEdit({ name: '', description: '', sort_order: ((rows?.length ?? 0) + 1) * 10 })}>Nova kategorija</button></div>
      {edit && (
        <form className="card form" onSubmit={save}>
          <div className="form-row">
            <label className="field"><span>Naziv</span><input className="input" value={edit.name} maxLength={60} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required autoFocus /></label>
            <label className="field"><span>Redosled</span><input className="input" type="number" value={edit.sort_order} onChange={(e) => setEdit({ ...edit, sort_order: Number(e.target.value) })} /></label>
          </div>
          <label className="field"><span>Opis</span><input className="input" value={edit.description} maxLength={300} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
          <div className="row"><button className="btn btn-primary btn-sm">Sačuvaj</button><button type="button" className="btn btn-sm" onClick={() => setEdit(null)}>Otkaži</button></div>
        </form>
      )}
      {rows === null ? <Spinner /> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>#</th><th>Naziv</th><th>Opis</th><th><span className="sr-only">Akcije</span></th></tr></thead>
          <tbody>{rows.map((c) => (
            <tr key={c.id}><td className="mono dim">{c.sort_order}</td><td style={{ fontWeight: 600 }}>{c.name}</td><td className="muted small">{c.description}</td>
              <td><div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                <button className="btn btn-sm" onClick={() => setEdit(c)}>Izmeni</button>
                <button className="btn btn-sm btn-danger" onClick={() => setDel(c)}>Obriši</button></div></td></tr>
          ))}</tbody>
        </table></div>
      )}
      {del && <Confirm title="Obrisati kategoriju?" danger confirmLabel="Obriši"
        text={table === 'categories' ? `Edukacije iz kategorije „${del.name}“ ostaju, ali bez kategorije.` : `Kategorija „${del.name}“ može se obrisati samo ako u njoj nema diskusija.`}
        onConfirm={async () => { const { error } = await supabase.from(table).delete().eq('id', del.id); if (error) toast(/foreign key/i.test(error.message) ? 'U kategoriji postoje diskusije — prvo ih premesti ili obriši.' : errMsg(error), 'error'); else { load(); onChange?.(); } }}
        onClose={() => setDel(null)} />}
    </section>
  );
}

export const AdminCategories = () => (
  <div className="stack">
    <p className="muted small">Kategorije su sekcije kursa. Redosled (manji broj = ranije) određuje kojim se redom sekcije otključavaju.
      Sekcije bez objavljenih videa se ne prikazuju članovima.</p>
    <CategoryManager table="categories" title="Sekcije (kategorije) edukacija" onChange={invalidateCategories} />
  </div>
);

/* ── Forum ────────────────────────────────────────── */
export function AdminForum() {
  const toast = useToast();
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [del, setDel] = useState<Thread | null>(null);
  const load = () => supabase.from('forum_threads').select('*').order('last_activity_at', { ascending: false }).limit(100).then(({ data }) => setThreads((data as Thread[]) ?? []));
  useEffect(() => { load(); }, []);
  const mod = async (t: Thread, patch: Partial<Thread>) => {
    const { error } = await supabase.from('forum_threads').update(patch).eq('id', t.id);
    if (error) toast(errMsg(error), 'error'); else load();
  };
  return (
    <div className="stack-lg">
      <section className="stack">
        <h2>Poslednje diskusije</h2>
        <p className="muted small">Pojedinačne komentare brišeš direktno u diskusiji (kao admin vidiš dugme za brisanje kod svakog). Blokiranje korisnika je u sekciji Korisnici.</p>
        {threads === null ? <Spinner /> : threads.length === 0 ? <div className="card"><Empty title="Još nema diskusija" /></div> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Naslov</th><th>Odgovora</th><th>Aktivnost</th><th><span className="sr-only">Akcije</span></th></tr></thead>
            <tbody>{threads.map((t) => (
              <tr key={t.id}>
                <td style={{ fontWeight: 600 }}><Link to={`/community/${t.id}`}>{t.title}</Link>
                  {t.is_pinned && <span className="badge badge-green" style={{ marginLeft: 8 }}>Istaknuto</span>}{t.is_locked && <span className="badge" style={{ marginLeft: 8 }}>Zaključano</span>}</td>
                <td className="mono">{t.reply_count}</td><td className="dim small">{ago(t.last_activity_at)}</td>
                <td><div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                  <button className="btn btn-sm" onClick={() => mod(t, { is_pinned: !t.is_pinned })}>{t.is_pinned ? 'Ukloni isticanje' : 'Istakni'}</button>
                  <button className="btn btn-sm" onClick={() => mod(t, { is_locked: !t.is_locked })}>{t.is_locked ? 'Otključaj' : 'Zaključaj'}</button>
                  <button className="btn btn-sm btn-danger" onClick={() => setDel(t)}>Obriši</button></div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
      <CategoryManager table="forum_categories" title="Kategorije foruma" />
      {del && <Confirm title="Obrisati diskusiju?" danger confirmLabel="Obriši" text={`„${del.title}“ i svi odgovori biće obrisani.`}
        onConfirm={async () => {
          const { error } = await supabase.from('forum_threads').delete().eq('id', del.id);
          if (error) return toast(errMsg(error), 'error');
          if (del.image_paths.length) await supabase.storage.from('forum-images').remove(del.image_paths);
          load();
        }} onClose={() => setDel(null)} />}
    </div>
  );
}

/* ── Obaveštenja ──────────────────────────────────── */
interface Announcement { id: string; title: string; body: string; created_at: string }
export function AdminAnnouncements() {
  const me = useMe();
  const toast = useToast();
  const [rows, setRows] = useState<Announcement[]>([]);
  const [busy, setBusy] = useState(false);
  const load = () => supabase.from('announcements').select('*').order('created_at', { ascending: false }).limit(50).then(({ data }) => setRows((data as Announcement[]) ?? []));
  useEffect(() => { load(); }, []);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form);
    const title = String(f.get('title')).trim(), body = String(f.get('body')).trim();
    if (title.length < 3) return toast('Naslov je obavezan.', 'error');
    setBusy(true);
    const { error } = await supabase.from('announcements').insert({ title, body, created_by: me.id });
    setBusy(false);
    if (error) return toast(errMsg(error), 'error');
    form.reset(); toast('Obaveštenje poslato svim aktivnim članovima'); load();
  };
  return (
    <div className="grid grid-2" style={{ alignItems: 'start' }}>
      <form className="card card-lg form" onSubmit={submit}>
        <h2>Novo obaveštenje</h2>
        <p className="muted small">Svi aktivni članovi ga odmah vide na dashboardu i u zvoncu. Nove edukacije šalju obaveštenje automatski.</p>
        <label className="field"><span>Naslov</span><input className="input" name="title" maxLength={140} required placeholder="Uživo analiza u četvrtak u 20h" /></label>
        <label className="field"><span>Tekst</span><textarea className="textarea" name="body" maxLength={4000} /></label>
        <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={busy}>{busy ? 'Šaljem…' : 'Pošalji svim članovima'}</button>
      </form>
      <section className="stack">
        <h2>Poslato</h2>
        {rows.length === 0 ? <div className="card"><Empty title="Još nema obaveštenja" /></div> : rows.map((a) => (
          <div key={a.id} className="card stack" style={{ gap: 6 }}>
            <div className="spread"><h3>{a.title}</h3><span className="dim tiny">{date(a.created_at)}</span></div>
            {a.body && <p className="muted small" style={{ whiteSpace: 'pre-wrap' }}>{a.body}</p>}
          </div>
        ))}
      </section>
    </div>
  );
}

/* ── AI statistika ────────────────────────────────── */
interface Topic { lesson_id: string | null; title: string; questions: number; unanswered: number }
interface Question { created_at: string; full_name: string; question: string; answered: boolean | null }
export function AdminAI() {
  const [days, setDays] = useState(30);
  const [topics, setTopics] = useState<Topic[] | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  useEffect(() => { setTopics(null); supabase.rpc('admin_ai_topics', { p_days: days }).then(({ data }) => setTopics((data as Topic[]) ?? [])); }, [days]);
  useEffect(() => { supabase.rpc('admin_recent_questions', { p_limit: 50 }).then(({ data }) => setQuestions((data as Question[]) ?? [])); }, []);
  const total = (topics ?? []).reduce((a, t) => a + Number(t.questions), 0) || 1;
  return (
    <div className="stack-lg">
      <section className="stack">
        <div className="spread"><h2>Najtraženije teme</h2>
          <div className="chips" role="group" aria-label="Period">{[7, 30, 90].map((d) => <button key={d} className="chip" aria-pressed={days === d} onClick={() => setDays(d)}>{d} dana</button>)}</div></div>
        <p className="muted small">Grupisano po edukaciji iz koje je AI odgovorio. Pitanja „bez odgovora“ pokazuju koje edukacije vredi snimiti.</p>
        {topics === null ? <Spinner /> : topics.length === 0 ? <div className="card"><Empty title="Još nema pitanja u ovom periodu" /></div> : (
          <div className="card stack">
            {topics.map((t) => (
              <div key={t.lesson_id ?? 'none'} className="stack" style={{ gap: 6 }}>
                <div className="spread small"><span style={{ fontWeight: 600 }}>{t.title}</span>
                  <span className="dim mono">{t.questions}{t.unanswered > 0 && <span className="badge badge-amber" style={{ marginLeft: 8 }}>{t.unanswered} bez odgovora</span>}</span></div>
                <div className="progress"><i style={{ width: `${(Number(t.questions) / total) * 100}%`, background: t.lesson_id ? 'var(--green)' : 'var(--amber)' }} /></div>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="stack">
        <h2>Poslednja pitanja</h2>
        {questions.length === 0 ? <div className="card"><Empty title="Još nema pitanja" /></div> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Pitanje</th><th>Član</th><th>Odgovoreno</th><th>Kada</th></tr></thead>
            <tbody>{questions.map((q, i) => (
              <tr key={i}><td style={{ minWidth: 260 }}>{q.question}</td><td className="muted small">{q.full_name}</td>
                <td>{q.answered ? <span className="badge badge-green">Da</span> : q.answered === false ? <span className="badge badge-amber">Nema u edukacijama</span> : '—'}</td>
                <td className="dim small">{ago(q.created_at)}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}
