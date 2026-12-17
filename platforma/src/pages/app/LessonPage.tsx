import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { errMsg, supabase } from '../../lib/supabase';
import { useMe } from '../../lib/auth';
import { isLocked, loadSections, toggleSaved, useCategories } from '../../lib/data';
import { LESSON_FIELDS, LESSON_LIST_FIELDS, type Lesson, type LessonListItem, type Progress } from '../../lib/types';
import { date, formatTime } from '../../lib/format';
import { parseTranscript } from '../../../../supabase/functions/_shared/transcript.ts';
import { VideoPlayer, type PlayerHandle } from '../../components/VideoPlayer';
import { Empty, Spinner, useToast } from '../../components/ui';
import { IconBack, IconBookmark, IconCheck, IconClock, IconLock, IconSearch, IconSpark } from '../../components/icons';

function highlight(text: string, q: string) {
  if (q.length < 2) return text;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return text;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}

export default function LessonPage() {
  const { slug = '' } = useParams();
  const [params] = useSearchParams();
  const startAt = Math.max(0, Number(params.get('t')) || 0);
  const me = useMe();
  const toast = useToast();
  const { byId } = useCategories();
  const player = useRef<PlayerHandle>(null);
  const [lesson, setLesson] = useState<Lesson | null | undefined>(undefined);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [saved, setSaved] = useState(false);
  const [related, setRelated] = useState<LessonListItem[]>([]);
  const [locked, setLocked] = useState(false);
  const [tab, setTab] = useState<'teme' | 'transkript'>('teme');
  const [tq, setTq] = useState('');
  const lastSave = useRef(0);
  const position = useRef(startAt);
  const autoDone = useRef(false); // automatsko „završeno“ samo jednom po otvaranju

  useEffect(() => {
    let alive = true;
    setLesson(undefined);
    autoDone.current = false;
    (async () => {
      const { data } = await supabase.from('lessons').select(LESSON_FIELDS).eq('slug', slug).maybeSingle();
      if (!alive) return;
      const l = data as Lesson | null;
      if (!l) { setLesson(null); return; }
      const secs = await loadSections();
      if (!alive) return;
      setLocked(isLocked(secs, l.category_id));
      setLesson(l);
      supabase.rpc('track_lesson_view', { p_lesson: l.id }).then(() => {});
      const [{ data: p }, { data: s }, { data: rel }] = await Promise.all([
        supabase.from('lesson_progress').select('*').eq('lesson_id', l.id).maybeSingle(),
        supabase.from('saved_lessons').select('lesson_id').eq('lesson_id', l.id).maybeSingle(),
        l.category_id
          ? supabase.from('lessons').select(LESSON_LIST_FIELDS).eq('category_id', l.category_id).eq('is_published', true)
              .gt('position', l.position).order('position').limit(1)
          : Promise.resolve({ data: [] }),
      ]);
      if (!alive) return;
      setProgress(p as Progress | null); setSaved(!!s); setRelated((rel as LessonListItem[]) ?? []);
    })();
    return () => { alive = false; };
  }, [slug]);

  // Čuvanje pozicije na svakih 15 s i pri izlasku sa stranice
  useEffect(() => {
    if (!lesson) return;
    const flush = () => { if (position.current > 5) supabase.rpc('save_lesson_progress', { p_lesson: lesson.id, p_position: Math.floor(position.current) }); };
    return flush;
  }, [lesson]);

  const segments = useMemo(() => (lesson ? parseTranscript(lesson.transcript, lesson.duration_sec) : []), [lesson]);
  const shownSegs = tq.length >= 2 ? segments.filter((s) => s.text.toLowerCase().includes(tq.toLowerCase())) : segments;

  if (lesson === undefined) return <div className="center-screen"><Spinner /></div>;
  if (lesson === null) return (
    <div className="card page"><Empty title="Edukacija nije pronađena">Možda je uklonjena ili link nije ispravan.
      <div style={{ marginTop: 16 }}><Link to="/edukacije" className="btn">Nazad na edukacije</Link></div></Empty></div>
  );

  const onTime = (sec: number) => {
    position.current = sec;
    // Odgledano 80% → lekcija se automatski označava kao završena
    if (!autoDone.current && !progress?.completed && lesson.duration_sec > 0 && sec >= lesson.duration_sec * 0.8) {
      autoDone.current = true;
      setCompleted(true);
      return;
    }
    if (Date.now() - lastSave.current > 15_000) {
      lastSave.current = Date.now();
      supabase.rpc('save_lesson_progress', { p_lesson: lesson.id, p_position: Math.floor(sec) });
    }
  };
  const setCompleted = async (value: boolean) => {
    const { error } = await supabase.rpc('save_lesson_progress', { p_lesson: lesson.id, p_position: Math.floor(position.current), p_completed: value });
    if (error) return toast(errMsg(error), 'error');
    setProgress((p) => ({ ...(p ?? { lesson_id: lesson.id, position_sec: 0, view_count: 1, last_viewed_at: '' }), completed: value }));
    toast(value ? 'Lekcija označena kao završena ✓' : 'Oznaka „završeno“ uklonjena');
  };
  const onSave = async () => {
    try { await toggleSaved(me.id, lesson.id, saved); setSaved(!saved); toast(saved ? 'Uklonjeno iz sačuvanih' : 'Sačuvano'); }
    catch (e) { toast(errMsg(e), 'error'); }
  };
  const cat = byId.get(lesson.category_id ?? '');

  return (
    <div className="page stack-lg">
      <div className="row row-wrap" style={{ gap: 8 }}>
        <Link to="/edukacije" className="btn btn-ghost btn-sm"><IconBack width={16} height={16} />Edukacije</Link>
        {cat && <><span className="dim">/</span><Link to={`/kategorije/${cat.slug}`} className="small muted">{cat.name}</Link></>}
      </div>

      <div className="lesson-layout">
        <div className="stack-lg">
          {locked ? (
            <div className="player"><div className="player-msg">
              <IconLock width={30} height={30} />
              <h2 style={{ color: 'var(--text)' }}>Ova sekcija je zaključana</h2>
              <p>Prvo završi sve videe iz prethodne sekcije — tada se ova automatski otključava.</p>
              <Link to="/edukacije" className="btn btn-primary" style={{ marginTop: 6 }}>Nazad na program</Link>
            </div></div>
          ) : (
            <VideoPlayer ref={player} lessonId={lesson.id} startAt={startAt} onTime={onTime}
              onEnded={() => { if (!progress?.completed && !autoDone.current) { autoDone.current = true; setCompleted(true); } }} />
          )}
          <div className="stack">
            <div className="spread" style={{ alignItems: 'flex-start' }}>
              <div className="grow">
                {!lesson.is_published && <span className="badge badge-amber" style={{ marginBottom: 8 }}>Nacrt — vidi samo admin</span>}
                <h1>{lesson.title}</h1>
                <div className="row row-wrap dim small" style={{ marginTop: 10, gap: 14 }}>
                  {cat && <span className="badge">{cat.name}</span>}
                  <span className="row" style={{ gap: 5 }}><IconClock width={15} height={15} />{formatTime(lesson.duration_sec)} min</span>
                  <span>Objavljeno {date(lesson.published_at)}</span>
                  {progress?.completed ? <span className="green">✓ Završeno</span>
                    : progress && lesson.duration_sec > 0 && progress.position_sec >= lesson.duration_sec / 100
                      ? <span className="green">Odgledano {Math.min(99, Math.round((progress.position_sec / lesson.duration_sec) * 100))}%</span> : null}
                </div>
              </div>
              {!locked && <div className="row row-wrap">
                <button className="btn" aria-pressed={saved} onClick={onSave}>
                  <IconBookmark width={16} height={16} fill={saved ? 'currentColor' : 'none'} />{saved ? 'Sačuvano' : 'Sačuvaj'}
                </button>
                <button className={`btn ${progress?.completed ? '' : 'btn-primary'}`} onClick={() => setCompleted(!progress?.completed)}>
                  <IconCheck width={16} height={16} />{progress?.completed ? 'Završeno' : 'Označi kao završeno'}
                </button>
              </div>}
            </div>
            {lesson.description && <p className="muted" style={{ whiteSpace: 'pre-wrap', maxWidth: 760 }}>{lesson.description}</p>}
            {startAt > 0 && <p className="alert alert-ok small">Video kreće od <strong className="mono">{formatTime(startAt)}</strong> — deo koji je preporučio AI asistent.</p>}
          </div>
        </div>

        {!locked && <aside className="card" style={{ padding: 0, position: 'sticky', top: 80 }}>
          <div className="tabs" role="tablist" style={{ padding: '0 12px', marginBottom: 0 }}>
            <button role="tab" aria-selected={tab === 'teme'} onClick={() => setTab('teme')}>Važne teme</button>
            <button role="tab" aria-selected={tab === 'transkript'} onClick={() => setTab('transkript')}>Transkript</button>
          </div>
          <div style={{ padding: 12 }}>
            {tab === 'teme' ? (
              lesson.chapters.length === 0 ? <p className="muted small" style={{ padding: 8 }}>Za ovu edukaciju još nema vremenskih oznaka.</p> : (
                <div className="chapters">
                  {lesson.chapters.map((c) => (
                    <button key={c.t} className="chapter" onClick={() => player.current?.seek(c.t)}>
                      <span className="t">{formatTime(c.t)}</span><span>{c.label}</span>
                    </button>
                  ))}
                </div>
              )
            ) : segments.length === 0 ? <p className="muted small" style={{ padding: 8 }}>Transkript još nije dodat.</p> : (
              <div className="stack">
                <div style={{ position: 'relative' }}>
                  <IconSearch width={16} height={16} style={{ position: 'absolute', left: 12, top: 14, color: 'var(--dim)' }} />
                  <input className="input" style={{ paddingLeft: 36, minHeight: 40 }} placeholder="Traži u transkriptu" value={tq}
                    onChange={(e) => setTq(e.target.value)} aria-label="Traži u transkriptu" />
                </div>
                <div className="transcript">
                  {shownSegs.map((s, i) => (
                    <div key={i} className="seg">
                      <button onClick={() => player.current?.seek(s.start)} aria-label={`Pusti od ${formatTime(s.start)}`}>{formatTime(s.start)}</button>
                      <span>{highlight(s.text, tq)}</span>
                    </div>
                  ))}
                  {shownSegs.length === 0 && <p className="muted small">Nema pogodaka.</p>}
                </div>
              </div>
            )}
          </div>
          <div style={{ padding: 12, borderTop: '1px solid var(--line)' }}>
            <Link to={`/asistent?q=${encodeURIComponent('Objasni mi ukratko: ' + lesson.title)}`} className="btn btn-block btn-sm">
              <IconSpark width={15} height={15} />Pitaj AI o ovoj temi
            </Link>
          </div>
        </aside>}
      </div>

      {related.length > 0 && (
        <section className="stack">
          <h2>Naredni video</h2>
          <div className="grid grid-cards">
            {related.map((r) => (
              <Link key={r.id} to={`/edukacije/${r.slug}`} className="card card-link stack" style={{ gap: 6 }}>
                <h3>{r.title}</h3><span className="dim small mono">{formatTime(r.duration_sec)}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
