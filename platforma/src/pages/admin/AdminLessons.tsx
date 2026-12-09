import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { callFunction, errMsg, supabase } from '../../lib/supabase';
import { useMe } from '../../lib/auth';
import { useCategories } from '../../lib/data';
import { date, formatTime, parseTime, plural, slugify } from '../../lib/format';
import { LESSON_FIELDS, type Lesson } from '../../lib/types';
import { chunkSegments, parseChapters, parseTranscript } from '../../../../supabase/functions/_shared/transcript.ts';
import { Alert, Confirm, Empty, Spinner, useToast } from '../../components/ui';
import { IconBack, IconPlay, IconPlus, IconSearch } from '../../components/icons';

const IDX: Record<Lesson['index_status'], [string, string]> = {
  none: ['Bez transkripta', ''], pending: ['Čeka indeksiranje', 'badge-amber'], ok: ['AI indeksirano', 'badge-green'], error: ['Greška indeksiranja', 'badge-red'],
};

export async function indexLesson(id: string): Promise<number> {
  const r = await callFunction<{ chunks: number }>('index-lesson', { lesson_id: id });
  return r.chunks;
}

export function AdminLessons() {
  const toast = useToast();
  const { byId } = useCategories();
  const [rows, setRows] = useState<Lesson[] | null>(null);
  const [q, setQ] = useState('');
  const [busyId, setBusyId] = useState('');
  const [del, setDel] = useState<Lesson | null>(null);
  const load = () => supabase.from('lessons').select('id, title, slug, category_id, position, is_published, published_at, duration_sec, index_status, index_error, updated_at')
    .order('position').then(({ data }) => setRows((data as Lesson[]) ?? []));
  useEffect(() => { load(); }, []);

  const reindex = async (l: Lesson) => {
    setBusyId(l.id);
    try { const n = await indexLesson(l.id); toast(`Indeksirano: ${n} ${plural(n, 'deo', 'dela', 'delova')} transkripta`); }
    catch (e) { toast((e as Error).message, 'error'); }
    setBusyId(''); load();
  };
  const order = (id: string | null): number => (id ? byId.get(id)?.sort_order ?? 1e9 : 1e9);
  const shown = (rows ?? []).filter((l) => l.title.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => order(a.category_id) - order(b.category_id) || a.position - b.position);

  return (
    <div className="stack">
      <div className="spread">
        <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: 420 }}>
          <IconSearch width={17} height={17} style={{ position: 'absolute', left: 13, top: 13, color: 'var(--dim)' }} />
          <input className="input" style={{ paddingLeft: 38 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pretraži edukacije" aria-label="Pretraži edukacije" />
        </div>
        <Link to="/admin/edukacije/nova" className="btn btn-primary"><IconPlus width={16} height={16} />Nova edukacija</Link>
      </div>
      {rows === null ? <Spinner /> : rows.length === 0 ? (
        <div className="card"><Empty icon={<IconPlay />} title="Još nema edukacija">Dodaj prvu edukaciju: naslov, video sa Bunny Stream-a i transkript.</Empty></div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Naslov</th><th>Sekcija · #</th><th>Status</th><th>AI</th><th>Trajanje</th><th>Izmenjeno</th><th><span className="sr-only">Akcije</span></th></tr></thead>
            <tbody>
              {shown.map((l) => (
                <tr key={l.id}>
                  <td style={{ fontWeight: 600, minWidth: 220 }}><Link to={`/admin/edukacije/${l.id}`}>{l.title}</Link></td>
                  <td className="muted">{byId.get(l.category_id ?? '')?.name ?? '—'} <span className="mono dim">#{l.position}</span></td>
                  <td>{l.is_published ? <span className="badge badge-green">Objavljeno</span> : <span className="badge badge-amber">Nacrt</span>}</td>
                  <td><span className={`badge ${IDX[l.index_status][1]}`} title={l.index_error ?? ''}>{IDX[l.index_status][0]}</span></td>
                  <td className="mono small">{formatTime(l.duration_sec)}</td>
                  <td className="dim small">{date(l.updated_at)}</td>
                  <td><div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                    {l.index_status !== 'none' && <button className="btn btn-sm" disabled={busyId === l.id} onClick={() => reindex(l)}>{busyId === l.id ? 'Indeksiram…' : 'Indeksiraj'}</button>}
                    <Link to={`/edukacije/${l.slug}`} className="btn btn-sm">Pogledaj</Link>
                    <Link to={`/admin/edukacije/${l.id}`} className="btn btn-sm">Izmeni</Link>
                    <button className="btn btn-sm btn-danger" onClick={() => setDel(l)}>Obriši</button>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {del && <Confirm title="Obrisati edukaciju?" danger confirmLabel="Obriši"
        text={<>„{del.title}“ će biti trajno obrisana, zajedno sa napretkom članova i AI indeksom. Video ostaje na Bunny Stream-u.</>}
        onConfirm={async () => { const { error } = await supabase.from('lessons').delete().eq('id', del.id); if (error) toast(errMsg(error), 'error'); else { toast('Edukacija obrisana'); load(); } }}
        onClose={() => setDel(null)} />}
    </div>
  );
}

const empty: Partial<Lesson> = { title: '', slug: '', description: '', category_id: null, video_provider: 'bunny', video_id: '', video_url: '', thumbnail_url: '', duration_sec: 0, position: 1, transcript: '', chapters: [], is_published: false };

export function LessonEditor() {
  const { id } = useParams();
  const isNew = !id;
  const me = useMe();
  const nav = useNavigate();
  const toast = useToast();
  const { categories } = useCategories();
  const [l, setL] = useState<Partial<Lesson> | null>(isNew ? empty : null);
  const [chaptersText, setChaptersText] = useState('');
  const [durText, setDurText] = useState('');
  const [slugTouched, setSlugTouched] = useState(!isNew);
  const [err, setErr] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isNew) return;
    Promise.all([
      supabase.from('lessons').select(LESSON_FIELDS).eq('id', id).single(),
      supabase.rpc('admin_lesson_video', { p_lesson: id }),
    ]).then(([{ data }, { data: v }]) => {
      const video = ((v as { video_id: string | null; video_url: string | null }[]) ?? [])[0];
      const x = { ...(data as unknown as Lesson), video_id: video?.video_id ?? '', video_url: video?.video_url ?? '' };
      setL(x);
      setChaptersText(x.chapters.map((c) => `${formatTime(c.t)} ${c.label}`).join('\n'));
      setDurText(x.duration_sec ? formatTime(x.duration_sec) : '');
    });
  }, [id, isNew]);

  const preview = useMemo(() => {
    const segs = parseTranscript(l?.transcript ?? '', l?.duration_sec ?? 0);
    const chunks = chunkSegments(segs, l?.duration_sec ?? 0);
    const t = l?.transcript ?? '';
    const format = /-->/.test(t) ? 'VTT/SRT titlovi' : /(^|\s)[[(]?\d{1,2}:\d{2}/.test(t) ? 'tekst sa vremenskim oznakama' : 'tekst bez oznaka (vreme se procenjuje)';
    return { segs: segs.length, chunks: chunks.length, format };
  }, [l?.transcript, l?.duration_sec]);

  if (!l) return <Spinner />;
  const set = (patch: Partial<Lesson>) => setL({ ...l, ...patch });

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!l) return;
    const duration = durText.trim() ? parseTime(durText.trim()) : 0;
    if (duration === null) return setErr('Trajanje upiši kao mm:ss ili h:mm:ss (npr. 08:32).');
    const slug = slugify(l.slug || l.title || '');
    if ((l.title ?? '').trim().length < 3) return setErr('Naslov je obavezan.');
    if (!slug) return setErr('URL naziv (slug) je obavezan.');
    if (l.is_published && l.video_provider === 'bunny' && !l.video_id?.trim()) return setErr('Za objavu je potreban Bunny video ID.');
    if (l.is_published && l.video_provider === 'url' && !/^https?:\/\//.test(l.video_url ?? '')) return setErr('Za objavu je potreban ispravan video link.');
    const row = {
      title: l.title!.trim(), slug, description: (l.description ?? '').trim(), category_id: l.category_id || null,
      video_provider: l.video_provider, video_id: l.video_id?.trim() || null, video_url: l.video_url?.trim() || null,
      thumbnail_url: l.thumbnail_url?.trim() || null, duration_sec: duration, position: Math.max(0, Math.round(Number(l.position) || 0)), transcript: l.transcript ?? '',
      chapters: parseChapters(chaptersText), is_published: !!l.is_published,
    };
    setBusy(true); setErr(''); setStatus('Čuvam…');
    const res = isNew
      ? await supabase.from('lessons').insert({ ...row, created_by: me.id }).select(LESSON_FIELDS).single()
      : await supabase.from('lessons').update(row).eq('id', id).select(LESSON_FIELDS).single();
    if (res.error) { setBusy(false); setStatus(''); return setErr(errMsg(res.error)); }
    const saved = res.data as unknown as Lesson;
    // Automatsko indeksiranje za AI kad se transkript promeni
    if (saved.index_status === 'pending') {
      setStatus('AI indeksira transkript…');
      try { const n = await indexLesson(saved.id); toast(`Sačuvano i indeksirano (${n} ${plural(n, 'deo', 'dela', 'delova')} transkripta) — AI ga već koristi`); }
      catch (e2) { toast(`Sačuvano, ali indeksiranje nije uspelo: ${(e2 as Error).message}`, 'error'); }
    } else toast('Edukacija sačuvana');
    setBusy(false); setStatus('');
    nav('/admin/edukacije');
  }

  async function readFile(file: File) {
    if (file.size > 2 * 1024 * 1024) return toast('Fajl je prevelik (najviše 2 MB).', 'error');
    set({ transcript: await file.text() });
  }

  return (
    <form className="stack-lg" onSubmit={save} style={{ maxWidth: 900 }}>
      <Link to="/admin/edukacije" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }}><IconBack width={16} height={16} />Sve edukacije</Link>
      <h2 style={{ fontSize: 24 }}>{isNew ? 'Nova edukacija' : 'Izmena edukacije'}</h2>
      {err && <Alert>{err}</Alert>}

      <section className="card card-lg form">
        <h3>Osnovno</h3>
        <label className="field"><span>Naslov</span>
          <input className="input" value={l.title} maxLength={140} required onChange={(e) => set({ title: e.target.value, ...(slugTouched ? {} : { slug: slugify(e.target.value) }) })} placeholder="Šta je lot i kako funkcioniše?" /></label>
        <div className="form-row">
          <label className="field"><span>URL naziv (slug)</span>
            <input className="input mono" value={l.slug} maxLength={80} onChange={(e) => { setSlugTouched(true); set({ slug: e.target.value }); }} />
            <span className="hint">Adresa: …/app/#/edukacije/{slugify(l.slug || l.title || '') || '…'}</span></label>
          <label className="field"><span>Sekcija (kategorija)</span>
            <select className="select" value={l.category_id ?? ''} onChange={(e) => set({ category_id: e.target.value || null })}>
              <option value="">Bez sekcije (uvek otključano)</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>
          <label className="field"><span>Redosled u sekciji</span>
            <input className="input mono" type="number" min={0} value={l.position ?? 0} onChange={(e) => set({ position: Number(e.target.value) })} />
            <span className="hint">1 = prvi video u sekciji, 2 = drugi…</span></label>
        </div>
        <label className="field"><span>Opis</span><textarea className="textarea" value={l.description} maxLength={2000} onChange={(e) => set({ description: e.target.value })} /></label>
      </section>

      <section className="card card-lg form">
        <h3>Video</h3>
        <div className="chips" role="radiogroup" aria-label="Izvor videa">
          <button type="button" className="chip" aria-pressed={l.video_provider === 'bunny'} onClick={() => set({ video_provider: 'bunny' })}>Bunny Stream (privatno)</button>
          <button type="button" className="chip" aria-pressed={l.video_provider === 'url'} onClick={() => set({ video_provider: 'url' })}>Link (YouTube / mp4)</button>
        </div>
        {l.video_provider === 'bunny' ? (
          <label className="field"><span>Bunny video ID</span>
            <input className="input mono" value={l.video_id ?? ''} onChange={(e) => set({ video_id: e.target.value })} placeholder="npr. 3f2a7c1e-…" />
            <span className="hint">Bunny → Stream → biblioteka → video → „Video ID“. Video je privatan: pušta se samo prijavljenim članovima preko potpisanog linka.</span></label>
        ) : (
          <label className="field"><span>Link do videa</span>
            <input className="input" type="url" value={l.video_url ?? ''} onChange={(e) => set({ video_url: e.target.value })} placeholder="https://…" />
            <span className="hint">Pažnja: YouTube i javni linkovi nisu privatni — svako ko ima link može da ga pogleda.</span></label>
        )}
        <div className="form-row">
          <label className="field"><span>Trajanje</span><input className="input mono" value={durText} onChange={(e) => setDurText(e.target.value)} placeholder="08:32" /></label>
          <label className="field"><span>Slika (thumbnail) — opciono</span><input className="input" type="url" value={l.thumbnail_url ?? ''} onChange={(e) => set({ thumbnail_url: e.target.value })} placeholder="https://…/thumbnail.jpg" /></label>
        </div>
      </section>

      <section className="card card-lg form">
        <h3>Vremenske oznake važnih tema</h3>
        <label className="field"><span className="sr-only">Vremenske oznake</span>
          <textarea className="textarea mono" rows={5} value={chaptersText} onChange={(e) => setChaptersText(e.target.value)} placeholder={'00:00 Uvod\n04:15 Šta je lot\n07:50 Primer na grafikonu'} />
          <span className="hint">Jedna tema po redu: vreme pa naziv. Prepoznato: {parseChapters(chaptersText).length}.</span></label>
      </section>

      <section className="card card-lg form">
        <div className="spread"><h3>Transkript</h3>
          <label className="btn btn-sm">Učitaj .vtt / .srt / .txt<input type="file" accept=".vtt,.srt,.txt,text/plain,text/vtt" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f); e.target.value = ''; }} /></label>
        </div>
        <label className="field"><span className="sr-only">Transkript</span>
          <textarea className="textarea" rows={12} value={l.transcript} onChange={(e) => set({ transcript: e.target.value })}
            placeholder={'[00:00] Dobrodošli u lekciju…\n[04:15] Lot predstavlja jedinicu kojom se meri veličina pozicije…'} /></label>
        {l.transcript ? (
          <p className="hint">Format: <strong>{preview.format}</strong> · {preview.segs} segmenata · {preview.chunks} delova za AI pretragu.
            {!isNew && l.index_status && <> Trenutno: <strong>{IDX[l.index_status][0]}</strong>.</>}</p>
        ) : <p className="hint">Bez transkripta AI asistent ne može da pronađe sadržaj ove edukacije.</p>}
        {l.index_status === 'error' && l.index_error && <Alert>{l.index_error}</Alert>}
      </section>

      <section className="card card-lg spread">
        <label className="check" style={{ fontSize: 15 }}>
          <input type="checkbox" checked={!!l.is_published} onChange={(e) => set({ is_published: e.target.checked })} />
          <span><strong>Objavljeno</strong><br /><span className="dim small">Vidljivo svim aktivnim članovima. Pri prvoj objavi svi dobijaju obaveštenje.</span></span>
        </label>
        <div className="row">
          {status && <span className="dim small row"><span className="spinner" style={{ width: 16, height: 16 }} />{status}</span>}
          <button className="btn btn-primary" disabled={busy}>{isNew ? 'Sačuvaj edukaciju' : 'Sačuvaj izmene'}</button>
        </div>
      </section>
    </form>
  );
}
