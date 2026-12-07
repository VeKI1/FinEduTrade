import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { loadProgressMap, loadSavedSet, useCategories } from '../../lib/data';
import { LESSON_LIST_FIELDS, type LessonListItem, type Progress } from '../../lib/types';
import { plural } from '../../lib/format';
import { LessonCard } from '../../components/LessonCard';
import { Empty, useDebounced } from '../../components/ui';
import { IconPlay, IconSearch } from '../../components/icons';

type Filter = 'sve' | 'nepogledane' | 'zapocete' | 'zavrsene' | 'sacuvane';
const FILTERS: [Filter, string][] = [['sve', 'Sve'], ['nepogledane', 'Nepogledane'], ['zapocete', 'Započete'], ['zavrsene', 'Završene'], ['sacuvane', 'Sačuvane']];

export default function Library({ fixedCategory }: { fixedCategory?: string }) {
  const [params, setParams] = useSearchParams();
  const { categories, byId } = useCategories();
  const [q, setQ] = useState(params.get('q') ?? '');
  const cat = fixedCategory ?? params.get('kategorija') ?? '';
  const filter = (params.get('filter') as Filter) || 'sve';
  const dq = useDebounced(q, 300);
  const [lessons, setLessons] = useState<LessonListItem[] | null>(null);
  const [progress, setProgress] = useState<Map<string, Progress>>(new Map());
  const [saved, setSaved] = useState<Set<string>>(new Set());

  useEffect(() => { loadProgressMap().then(setProgress); loadSavedSet().then(setSaved); }, []);

  useEffect(() => {
    let alive = true;
    setLessons(null);
    const run = async () => {
      if (dq.trim().length >= 2) {
        const { data } = await supabase.rpc('search_lessons', { p_query: dq, p_category: cat || null }).eq('is_published', true).select(LESSON_LIST_FIELDS);
        return (data as LessonListItem[]) ?? [];
      }
      let query = supabase.from('lessons').select(LESSON_LIST_FIELDS).eq('is_published', true).order('published_at', { ascending: false });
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
  const fixed = fixedCategory ? byId.get(fixedCategory) : null;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <span className="kicker">{fixed ? 'Kategorija' : 'Biblioteka'}</span>
          <h1 style={{ marginTop: 6 }}>{fixed ? fixed.name : 'Video edukacije'}</h1>
          <p>{fixed ? fixed.description : 'Pronađi edukaciju po nazivu, kategoriji ili ključnoj reči iz samog snimka.'}</p>
        </div>
      </div>

      <div className="stack" style={{ marginBottom: 20 }}>
        <div style={{ position: 'relative' }}>
          <IconSearch width={18} height={18} style={{ position: 'absolute', left: 14, top: 13, color: 'var(--dim)' }} />
          <label htmlFor="lib-q" className="sr-only">Pretraži edukacije</label>
          <input id="lib-q" className="input" style={{ paddingLeft: 42 }} value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Pretraži: lot, spread, stop loss, psihologija…" type="search" />
        </div>
        {!fixedCategory && (
          <div className="chips" role="group" aria-label="Kategorija">
            <button className="chip" aria-pressed={!cat} onClick={() => set('kategorija', '')}>Sve kategorije</button>
            {categories.map((c) => <button key={c.id} className="chip" aria-pressed={cat === c.id} onClick={() => set('kategorija', c.id)}>{c.name}</button>)}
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
      ) : (
        <>
          <p className="dim small" style={{ marginBottom: 12 }}>{shown.length} {plural(shown.length, 'edukacija', 'edukacije', 'edukacija')}</p>
          <div className="grid grid-cards stagger">
            {shown.map((l) => <LessonCard key={l.id} lesson={l} category={byId.get(l.category_id ?? '')} progress={progress.get(l.id)} />)}
          </div>
        </>
      )}
    </div>
  );
}
