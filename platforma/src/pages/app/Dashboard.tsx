import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useMe } from '../../lib/auth';
import { loadProgressMap, useCategories } from '../../lib/data';
import { LESSON_LIST_FIELDS, type LessonListItem, type Notification, type Progress as P } from '../../lib/types';
import { ago, formatTime } from '../../lib/format';
import { LessonCard, Thumb } from '../../components/LessonCard';
import { Empty, Progress, Spinner } from '../../components/ui';
import { IconArrow, IconBell, IconBookmark, IconPlay, IconSpark } from '../../components/icons';

interface State {
  total: number; latest: LessonListItem[]; recent: LessonListItem[]; saved: LessonListItem[];
  progress: Map<string, P>; notifications: Notification[];
}

export default function Dashboard() {
  const me = useMe();
  const nav = useNavigate();
  const { byId } = useCategories();
  const [s, setS] = useState<State | null>(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    (async () => {
      const progress = await loadProgressMap();
      const recentIds = [...progress.values()].sort((a, b) => b.last_viewed_at.localeCompare(a.last_viewed_at)).slice(0, 4).map((p) => p.lesson_id);
      const [{ count }, { data: latest }, { data: recent }, { data: savedRows }, { data: notifications }] = await Promise.all([
        supabase.from('lessons').select('id', { count: 'exact', head: true }).eq('is_published', true),
        supabase.from('lessons').select(LESSON_LIST_FIELDS).eq('is_published', true).order('published_at', { ascending: false }).limit(3),
        recentIds.length ? supabase.from('lessons').select(LESSON_LIST_FIELDS).in('id', recentIds) : Promise.resolve({ data: [] }),
        supabase.from('saved_lessons').select(`created_at, lessons(${LESSON_LIST_FIELDS})`).order('created_at', { ascending: false }).limit(4),
        supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(5),
      ]);
      const order = new Map(recentIds.map((id, i) => [id, i]));
      setS({
        total: count ?? 0,
        latest: (latest as LessonListItem[]) ?? [],
        recent: ((recent as LessonListItem[]) ?? []).sort((a, b) => order.get(a.id)! - order.get(b.id)!),
        saved: ((savedRows ?? []) as unknown as { lessons: LessonListItem | null }[]).map((r) => r.lessons).filter((l): l is LessonListItem => !!l),
        progress, notifications: (notifications as Notification[]) ?? [],
      });
    })();
  }, []);

  if (!s) return <div className="center-screen"><Spinner /></div>;
  const completed = [...s.progress.values()].filter((p) => p.completed).length;
  const pct = s.total ? Math.round((completed / s.total) * 100) : 0;
  const resume = s.recent.find((l) => !s.progress.get(l.id)?.completed);
  const resumeP = resume ? s.progress.get(resume.id)! : null;
  const firstName = me.full_name.split(' ')[0] || 'trejderu';
  const ask = (e: FormEvent) => { e.preventDefault(); if (q.trim()) nav(`/asistent?q=${encodeURIComponent(q.trim())}`); };

  return (
    <div className="page stack-lg">
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <span className="kicker">Dashboard</span>
          <h1 style={{ marginTop: 6 }}>Zdravo, {firstName} 👋</h1>
          <p>{s.total ? 'Nastavi da učiš — svaki dan malo bliže konzistentnim rezultatima.' : 'Dobrodošao u akademiju.'}</p>
        </div>
        <Link to="/edukacije" className="btn btn-primary"><IconPlay width={16} height={16} />Sve edukacije</Link>
      </div>

      <div className="grid grid-stats stagger">
        <div className="card stat"><span className="stat-value">{s.total}</span><span className="stat-label">Dostupnih edukacija</span></div>
        <div className="card stat"><span className="stat-value">{completed}</span><span className="stat-label">Završenih lekcija</span></div>
        <div className="card stat">
          <span className="stat-value green">{pct}%</span><span className="stat-label">Završeno od ukupnog</span>
          <Progress value={pct} label="Procenat završenih edukacija" />
        </div>
        <div className="card stat"><span className="stat-value">{s.saved.length}</span><span className="stat-label">Sačuvanih lekcija</span></div>
      </div>

      <div className="grid grid-2">
        {resume && resumeP ? (
          <Link to={`/edukacije/${resume.slug}?t=${resumeP.position_sec}`} className="card card-lg card-link" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,150px) 1fr', gap: 18, alignItems: 'center' }}>
            <div className="thumb" style={{ borderRadius: 10 }}><Thumb lesson={resume} /></div>
            <div className="stack" style={{ gap: 8 }}>
              <span className="kicker">Nastavi tamo gde si stao</span>
              <h3>{resume.title}</h3>
              <Progress value={resume.duration_sec ? (resumeP.position_sec / resume.duration_sec) * 100 : 0} label="Odgledano" />
              <span className="dim small mono">{formatTime(resumeP.position_sec)} / {formatTime(resume.duration_sec)}</span>
              <span className="btn btn-primary btn-sm resume-btn" style={{ alignSelf: 'flex-start', marginTop: 4 }}>
                <IconPlay width={14} height={14} fill="currentColor" />Nastavi gledanje od {formatTime(resumeP.position_sec)}
              </span>
            </div>
          </Link>
        ) : (
          <div className="card card-lg stack">
            <span className="kicker">Nastavi tamo gde si stao</span>
            <p className="muted">Još nisi započeo nijednu edukaciju. Kreni od osnova.</p>
            <Link to="/kategorije" className="btn" style={{ alignSelf: 'flex-start' }}>Pregledaj kategorije <IconArrow width={16} height={16} /></Link>
          </div>
        )}

        <form onSubmit={ask} className="card card-lg stack" style={{ background: 'radial-gradient(500px 200px at 90% 0%, rgba(47,211,90,0.12), transparent 70%), var(--surface)' }}>
          <span className="kicker row" style={{ gap: 8 }}><IconSpark width={16} height={16} />AI asistent</span>
          <h3>Pitaj bilo šta iz edukacija</h3>
          <p className="muted small">Asistent pretražuje sve snimke i vodi te na tačan minut gde se tema objašnjava.</p>
          <div className="row">
            <label className="sr-only" htmlFor="dash-ask">Pitanje za AI asistenta</label>
            <input id="dash-ask" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Npr. Šta je lot u tradingu?" maxLength={1000} />
            <button className="btn btn-primary" aria-label="Pošalji pitanje"><IconArrow width={18} height={18} /></button>
          </div>
        </form>
      </div>

      {s.recent.length > 0 && (
        <section className="stack">
          <div className="spread"><h2>Poslednje gledano</h2></div>
          <div className="grid grid-cards stagger">
            {s.recent.map((l) => <LessonCard key={l.id} lesson={l} category={byId.get(l.category_id ?? '')} progress={s.progress.get(l.id)} />)}
          </div>
        </section>
      )}

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: 24, alignItems: 'start' }}>
        <section className="stack">
          <div className="spread"><h2>Najnovije edukacije</h2><Link to="/edukacije" className="green small">Sve →</Link></div>
          {s.latest.length === 0 ? (
            <div className="card"><Empty icon={<IconPlay />} title="Još nema objavljenih edukacija">Obavestićemo te čim prva bude objavljena.</Empty></div>
          ) : (
            <div className="card" style={{ padding: 8 }}>
              {s.latest.map((l) => (
                <Link key={l.id} to={`/edukacije/${l.slug}`} className="notice">
                  <div className="thumb" style={{ width: 96, borderRadius: 8, flexShrink: 0 }}><Thumb lesson={l} /></div>
                  <span className="grow">
                    <span style={{ fontWeight: 600, display: 'block' }}>{l.title}</span>
                    <span className="dim small">{byId.get(l.category_id ?? '')?.name ?? 'Edukacija'} · {formatTime(l.duration_sec)}</span>
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="stack">
          <div className="spread"><h2>Obaveštenja</h2><Link to="/obavestenja" className="green small">Sva →</Link></div>
          <div className="card" style={{ padding: 8 }}>
            {s.notifications.length === 0 && <Empty icon={<IconBell />} title="Nema novih obaveštenja" />}
            {s.notifications.map((n) => (
              <Link key={n.id} to={n.link || '/dashboard'} className={`notice ${n.read_at ? '' : 'unread'}`}>
                <span className="dot" style={{ marginTop: 7, opacity: n.read_at ? 0 : 1 }} />
                <span className="grow"><span style={{ fontWeight: 600, display: 'block', fontSize: 14 }}>{n.title}</span>
                  <span className="dim tiny">{ago(n.created_at)}</span></span>
              </Link>
            ))}
          </div>
        </section>
      </div>

      <section className="stack">
        <div className="spread"><h2>Sačuvane lekcije</h2><Link to="/sacuvano" className="green small">Sve →</Link></div>
        {s.saved.length === 0 ? (
          <div className="card"><Empty icon={<IconBookmark />} title="Nemaš sačuvanih lekcija">Klikni „Sačuvaj“ na bilo kojoj edukaciji da je dodaš ovde.</Empty></div>
        ) : (
          <div className="grid grid-cards stagger">
            {s.saved.map((l) => <LessonCard key={l.id} lesson={l} category={byId.get(l.category_id ?? '')} progress={s.progress.get(l.id)} />)}
          </div>
        )}
      </section>
    </div>
  );
}
