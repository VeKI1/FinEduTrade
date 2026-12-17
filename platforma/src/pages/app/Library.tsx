import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { isLocked, loadProgressMap, loadSavedSet, loadSections, useCategories } from '../../lib/data';
import { LESSON_LIST_FIELDS, type Category, type LessonListItem, type Progress as P, type SectionState } from '../../lib/types';
import { plural } from '../../lib/format';
import { LessonCard } from '../../components/LessonCard';
import { Empty, Progress, useDebounced } from '../../components/ui';
import { IconCheck, IconLock, IconPlay, IconSearch } from '../../components/icons';

type Filter = 'sve' | 'nepogledane' | 'zapocete' | 'zavrsene' | 'sacuvane';
const FILTERS: [Filter, string][] = [['sve', 'Sve'], ['nepogledane', 'Nepogledane'], ['zapocete', 'Započete'], ['zavrsene', 'Završene'], ['sacuvane', 'Sačuvane']];

const byOrder = (a: LessonListItem, b: LessonListItem) =>
  a.position - b.position || (a.published_at ?? '').localeCompare(b.published_at ?? '');

/** Jedna sekcija programa: zaglavlje sa napretkom i lekcije po redu. */
function SectionBlock({ no, category, lessons, state, prevName, progress }: {
  no: number; category: Category; lessons: LessonListItem[]; state?: SectionState; prevName?: string; progress: Map<string, P>;
}) {
  const locked = state?.unlocked === false;
  const done = state ? state.done : lessons.filter((l) => progress.get(l.id)?.completed).length;
  const total = state ? state.total : lessons.length;
  const finished = total > 0 && done >= total;
  // Procenat: završeni videi = 100%, započeti po odgledanom delu
  const pct = finished ? 100 : lessons.length === 0 ? 0 : Math.round(lessons.reduce((sum, l) => {
    const p = progress.get(l.id);
    if (p?.completed) return sum + 100;
    return sum + (p && l.duration_sec ? Math.min(99, (p.position_sec / l.duration_sec) * 100) : 0);
  }, 0) / lessons.length);
  return (
    <section className={`section-block ${locked ? 'is-locked' : ''} ${finished ? 'is-done' : ''}`} aria-labelledby={`sec-${category.id}`}>
      <div className="section-head">
        <span className="section-no" aria-hidden="true">{finished ? <IconCheck width={20} height={20} /> : locked ? <IconLock width={18} height={18} /> : String(no).padStart(2, '0')}</span>
        <div>
          <span className="kicker" style={{ fontSize: 11 }}>Sekcija {no}</span>
          <h2 id={`sec-${category.id}`} style={{ marginTop: 2 }}><Link to={`/kategorije/${category.slug}`}>{category.name}</Link></h2>
          {locked ? (
            <p className="dim small" style={{ marginTop: 4 }}>Zaključano — završi sve videe iz sekcije „{prevName}“ da otključaš.</p>
          ) : category.description ? <p className="muted small" style={{ marginTop: 4 }}>{category.description}</p> : null}
        </div>
        <div className="section-progress">
          <span className="small dim">{finished
            ? <><strong className="green">Završeno</strong> · 100%</>
            : <><strong className={pct > 0 ? 'green' : ''}>{pct}%</strong> · {done} od {total} {plural(total, 'video', 'videa', 'videa')}</>}</span>
          <Progress value={pct} label={`Napredak u sekciji ${category.name}`} />
        </div>
      </div>
      <div className="grid grid-cards stagger">
        {lessons.map((l, i) => <LessonCard key={l.id} lesson={l} progress={progress.get(l.id)} locked={locked} index={i + 1} />)}
      </div>
    </section>
  );
}

export default function Library({ fixedCategory }: { fixedCategory?: string }) {
  const [params, setParams] = useSearchParams();
  const { categories, byId } = useCategories();
  const [q, setQ] = useState(params.get('q') ?? '');
  const cat = fixedCategory ?? params.get('kategorija') ?? '';
  const filter = (params.get('filter') as Filter) || 'sve';
  const dq = useDebounced(q, 300);
  const [lessons, setLessons] = useState<LessonListItem[] | null>(null);
  const [progress, setProgress] = useState<Map<string, P>>(new Map());
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [sections, setSections] = useState<Map<string, SectionState>>(new Map());

  useEffect(() => { loadProgressMap().then(setProgress); loadSavedSet().then(setSaved); loadSections().then(setSections); }, []);

  useEffect(() => {
    let alive = true;
    setLessons(null);
    const run = async () => {
      if (dq.trim().length >= 2) {
        const { data } = await supabase.rpc('search_lessons', { p_query: dq, p_category: cat || null }).eq('is_published', true).select(LESSON_LIST_FIELDS);
        return (data as LessonListItem[]) ?? [];
      }
      let query = supabase.from('lessons').select(LESSON_LIST_FIELDS).eq('is_published', true).order('position').order('published_at');
      if (cat) query = query.eq('category_id', cat);
      const { data } = await query;
      return (data as LessonListItem[]) ?? [];
    };
    run().then((r) => alive && setLessons(r));
    return () => { alive = false; };
  }, [dq, cat]);

  const set = (k: string, v: string) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };
  useEffect(() => { const t = setTimeout(() => set('q', dq.trim()), 0); return () => clearTimeout(t); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = (lessons ?? []).filter((l) => {
    const p = progress.get(l.id);
    switch (filter) {
      case 'nepogledane': return !p;
      case 'zapocete': return !!p && !p.completed;
      case 'zavrsene': return !!p?.completed;
      case 'sacuvane': return saved.has(l.id);
      default: return true;
    }
  });

  // Poslednji započet (nezavršen) video — za dugme „Nastavi gledanje“
  const resume = (lessons ?? [])
    .map((l) => ({ l, p: progress.get(l.id) }))
    .filter((x): x is { l: LessonListItem; p: P } => !!x.p && !x.p.completed && x.p.position_sec > 5 && !isLocked(sections, x.l.category_id))
    .sort((a, b) => b.p.last_viewed_at.localeCompare(a.p.last_viewed_at))[0];

  // Program po sekcijama: prikazuje se kad nema pretrage ni filtera
  const programView = !dq.trim() && filter === 'sve' && (!cat || !!fixedCategory);
  const sectionList = categories
    .map((c) => ({ c, items: shown.filter((l) => l.category_id === c.id).sort(byOrder) }))
    .filter((x) => x.items.length > 0);
  const loose = shown.filter((l) => !l.category_id || !byId.has(l.category_id));
  const fixed = fixedCategory ? byId.get(fixedCategory) : null;
  const fixedIndex = fixed ? categories.filter((c) => sections.has(c.id)).findIndex((c) => c.id === fixed.id) : -1;
  const sectionsWithLessons = categories.filter((c) => sections.has(c.id));
  const prevName = (c: Category) => { const i = sectionsWithLessons.findIndex((x) => x.id === c.id); return i > 0 ? sectionsWithLessons[i - 1].name : ''; };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <span className="kicker">{fixed ? `Sekcija ${fixedIndex >= 0 ? fixedIndex + 1 : ''}` : 'Biblioteka'}</span>
          <h1 style={{ marginTop: 6 }}>{fixed ? fixed.name : 'Video edukacije'}</h1>
          <p>{fixed ? fixed.description : 'Idi redom kroz sekcije — sledeća se otključava kad završiš sve videe iz prethodne.'}</p>
        </div>
        {resume && (
          <Link to={`/edukacije/${resume.l.slug}?t=${resume.p.position_sec}`} className="btn btn-primary resume-btn">
            <IconPlay width={16} height={16} fill="currentColor" />Nastavi gledanje: {resume.l.title.length > 32 ? resume.l.title.slice(0, 30) + '…' : resume.l.title}
          </Link>
        )}
      </div>

      <div className="stack" style={{ marginBottom: 24 }}>
        <div style={{ position: 'relative' }}>
          <IconSearch width={18} height={18} style={{ position: 'absolute', left: 14, top: 13, color: 'var(--dim)' }} />
          <label htmlFor="lib-q" className="sr-only">Pretraži edukacije</label>
          <input id="lib-q" className="input" style={{ paddingLeft: 42 }} value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Pretraži: lot, spread, stop loss, psihologija…" type="search" />
        </div>
        {!fixedCategory && (
          <div className="chips" role="group" aria-label="Sekcija">
            <button className="chip" aria-pressed={!cat} onClick={() => set('kategorija', '')}>Ceo program</button>
            {sectionsWithLessons.map((c) => <button key={c.id} className="chip" aria-pressed={cat === c.id} onClick={() => set('kategorija', c.id)}>{c.name}</button>)}
          </div>
        )}
        <div className="chips" role="group" aria-label="Status">
          {FILTERS.map(([k, label]) => <button key={k} className="chip" aria-pressed={filter === k} onClick={() => set('filter', k === 'sve' ? '' : k)}>{label}</button>)}
        </div>
      </div>

      {lessons === null ? (
        <div className="grid grid-cards">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton" style={{ height: 270 }} />)}</div>
      ) : shown.length === 0 ? (
        <div className="card"><Empty icon={<IconPlay />} title={dq ? 'Nema rezultata' : 'Nema edukacija ovde'}>
          {dq ? 'Probaj drugu reč ili pitaj AI asistenta — on pretražuje i sadržaj snimaka.' : 'Kada administrator objavi edukacije, pojaviće se ovde.'}
        </Empty></div>
      ) : programView ? (
        <div className="stack-lg" style={{ gap: 40 }}>
          {sectionList.map(({ c, items }) => (
            <SectionBlock key={c.id} no={sectionsWithLessons.findIndex((x) => x.id === c.id) + 1} category={c} lessons={items}
              state={sections.get(c.id)} prevName={prevName(c)} progress={progress} />
          ))}
          {loose.length > 0 && (
            <section className="section-block">
              <h2>Dodatne edukacije</h2>
              <div className="grid grid-cards">{loose.map((l) => <LessonCard key={l.id} lesson={l} progress={progress.get(l.id)} />)}</div>
            </section>
          )}
        </div>
      ) : (
        <>
          <p className="dim small" style={{ marginBottom: 12 }}>{shown.length} {plural(shown.length, 'edukacija', 'edukacije', 'edukacija')}</p>
          <div className="grid grid-cards stagger">
            {shown.map((l) => <LessonCard key={l.id} lesson={l} category={byId.get(l.category_id ?? '')} progress={progress.get(l.id)}
              locked={isLocked(sections, l.category_id)} />)}
          </div>
        </>
      )}
    </div>
  );
}
