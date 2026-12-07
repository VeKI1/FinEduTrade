import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { errMsg, supabase } from '../../lib/supabase';
import { useMe } from '../../lib/auth';
import { ago } from '../../lib/format';
import type { ForumCategory, Member, Post, Thread } from '../../lib/types';
import { Alert, Avatar, Confirm, Empty, Spinner, useDebounced, useToast } from '../../components/ui';
import { IconBack, IconChat, IconHeart, IconImage, IconLock, IconPin, IconPlus, IconSearch, IconTrash } from '../../components/icons';

const BUCKET = 'forum-images';
const MAX_IMAGES = 4, MAX_MB = 5;

/* ── Pomoćne ──────────────────────────────────────── */
async function loadMembers(ids: (string | null)[]): Promise<Map<string, Member>> {
  const uniq = [...new Set(ids.filter((x): x is string => !!x))];
  if (!uniq.length) return new Map();
  const { data } = await supabase.from('member_directory').select('*').in('id', uniq);
  return new Map(((data as Member[]) ?? []).map((m) => [m.id, m]));
}

async function uploadImages(files: File[], uid: string): Promise<string[]> {
  const paths: string[] = [];
  for (const f of files) {
    const ext = (f.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '');
    const path = `${uid}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type, upsert: false });
    if (error) throw error;
    paths.push(path);
  }
  return paths;
}

function useSignedUrls(paths: string[]): Map<string, string> {
  const [map, setMap] = useState<Map<string, string>>(new Map());
  const key = paths.join('|');
  useEffect(() => {
    if (!paths.length) return;
    supabase.storage.from(BUCKET).createSignedUrls(paths, 3600).then(({ data }) => {
      setMap(new Map((data ?? []).filter((d) => d.signedUrl).map((d) => [d.path!, d.signedUrl])));
    });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return map;
}

function Images({ paths, urls }: { paths: string[]; urls: Map<string, string> }) {
  if (!paths.length) return null;
  return (
    <div className="post-images">
      {paths.map((p) => urls.get(p) ? (
        <a key={p} href={urls.get(p)} target="_blank" rel="noopener noreferrer"><img src={urls.get(p)} alt="Slika ili grafikon koji je postavio član" loading="lazy" /></a>
      ) : <div key={p} className="skeleton" style={{ aspectRatio: '4/3' }} />)}
    </div>
  );
}

function ImagePicker({ files, setFiles }: { files: File[]; setFiles: (f: File[]) => void }) {
  const toast = useToast();
  const [previews, setPreviews] = useState<string[]>([]);
  useEffect(() => {
    const u = files.map((f) => URL.createObjectURL(f)); setPreviews(u);
    return () => u.forEach(URL.revokeObjectURL);
  }, [files]);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="uploads">
        {previews.map((u, i) => (
          <div key={u} className="upload-thumb"><img src={u} alt={`Izabrana slika ${i + 1}`} />
            <button type="button" aria-label="Ukloni sliku" onClick={() => setFiles(files.filter((_, j) => j !== i))}>×</button></div>
        ))}
      </div>
      {files.length < MAX_IMAGES && (
        <label className="btn btn-sm" style={{ alignSelf: 'flex-start' }}>
          <IconImage width={16} height={16} />Dodaj sliku ili grafikon
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={(e) => {
            const picked = [...(e.target.files ?? [])];
            const ok = picked.filter((f) => f.size <= MAX_MB * 1024 * 1024);
            if (ok.length < picked.length) toast(`Slika može imati najviše ${MAX_MB} MB.`, 'error');
            setFiles([...files, ...ok].slice(0, MAX_IMAGES)); e.target.value = '';
          }} />
        </label>
      )}
    </div>
  );
}

function useForumCategories() {
  const [cats, setCats] = useState<ForumCategory[]>([]);
  useEffect(() => { supabase.from('forum_categories').select('*').order('sort_order').then(({ data }) => setCats((data as ForumCategory[]) ?? [])); }, []);
  return cats;
}

/* ── Lista tema ───────────────────────────────────── */
export function Community() {
  const cats = useForumCategories();
  const [params, setParams] = useSearchParams();
  const cat = params.get('kategorija') ?? '';
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [members, setMembers] = useState<Map<string, Member>>(new Map());

  useEffect(() => {
    let alive = true; setThreads(null);
    (async () => {
      let rows: Thread[];
      if (dq.trim().length >= 2) {
        const { data } = await supabase.rpc('search_forum', { p_query: dq, p_category: cat || null });
        rows = (data as Thread[]) ?? [];
      } else {
        let query = supabase.from('forum_threads').select('*').order('is_pinned', { ascending: false }).order('last_activity_at', { ascending: false }).limit(60);
        if (cat) query = query.eq('category_id', cat);
        rows = ((await query).data as Thread[]) ?? [];
      }
      const m = await loadMembers(rows.map((t) => t.author_id));
      if (alive) { setThreads(rows); setMembers(m); }
    })();
    return () => { alive = false; };
  }, [dq, cat]);

  const catName = new Map(cats.map((c) => [c.id, c.name]));
  return (
    <div className="page">
      <div className="page-head">
        <div><span className="kicker">Community</span><h1 style={{ marginTop: 6 }}>Zajednica članova</h1>
          <p>Postavljaj pitanja, deli analize i uči od drugih trejdera.</p></div>
        <Link to={`/community/nova${cat ? `?kategorija=${cat}` : ''}`} className="btn btn-primary"><IconPlus width={16} height={16} />Nova diskusija</Link>
      </div>
      <div className="stack" style={{ marginBottom: 18 }}>
        <div style={{ position: 'relative' }}>
          <IconSearch width={18} height={18} style={{ position: 'absolute', left: 14, top: 13, color: 'var(--dim)' }} />
          <input className="input" style={{ paddingLeft: 42 }} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pretraži diskusije" aria-label="Pretraži diskusije" />
        </div>
        <div className="chips" role="group" aria-label="Kategorija diskusija">
          <button className="chip" aria-pressed={!cat} onClick={() => setParams({}, { replace: true })}>Sve</button>
          {cats.map((c) => <button key={c.id} className="chip" aria-pressed={cat === c.id} onClick={() => setParams({ kategorija: c.id }, { replace: true })}>{c.name}</button>)}
        </div>
      </div>
      {threads === null ? <div className="center-screen"><Spinner /></div> : threads.length === 0 ? (
        <div className="card"><Empty icon={<IconChat />} title={dq ? 'Nema rezultata' : 'Još nema diskusija'}>{dq ? 'Probaj drugu reč.' : 'Budi prvi koji će otvoriti temu.'}</Empty></div>
      ) : (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          {threads.map((t) => {
            const a = members.get(t.author_id ?? '');
            return (
              <Link key={t.id} to={`/community/${t.id}`} className="thread-row">
                <div className="row" style={{ alignItems: 'flex-start', minWidth: 0 }}>
                  <Avatar name={a?.full_name ?? '?'} />
                  <div className="grow">
                    <div className="row row-wrap" style={{ gap: 8 }}>
                      {t.is_pinned && <span className="badge badge-green"><IconPin width={12} height={12} />Istaknuto</span>}
                      {t.is_locked && <span className="badge"><IconLock width={12} height={12} />Zaključano</span>}
                      <h3 style={{ fontSize: 15.5 }}>{t.title}</h3>
                    </div>
                    <p className="dim small" style={{ marginTop: 4 }}>{a?.full_name ?? 'Bivši član'} · {catName.get(t.category_id) ?? ''} · {ago(t.last_activity_at)}</p>
                  </div>
                </div>
                <div className="thread-stats">
                  <span><IconChat width={15} height={15} />{t.reply_count}</span>
                  <span><IconHeart width={15} height={15} />{t.like_count}</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ── Nova tema ────────────────────────────────────── */
export function NewThread() {
  const me = useMe();
  const cats = useForumCategories();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [files, setFiles] = useState<File[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const title = String(f.get('title')).trim(), body = String(f.get('body')).trim(), category_id = String(f.get('category'));
    if (title.length < 5) return setErr('Naslov treba da ima bar 5 znakova.');
    if (!body) return setErr('Napiši tekst diskusije.');
    if (!category_id) return setErr('Izaberi kategoriju.');
    setBusy(true); setErr('');
    try {
      const image_paths = await uploadImages(files, me.id);
      const { data, error } = await supabase.from('forum_threads').insert({ title, body, category_id, image_paths, author_id: me.id }).select('id').single();
      if (error) throw error;
      nav(`/community/${data.id}`, { replace: true });
    } catch (e2) { setErr(errMsg(e2)); setBusy(false); }
  }

  return (
    <div className="page" style={{ maxWidth: 780 }}>
      <Link to="/community" className="btn btn-ghost btn-sm" style={{ marginBottom: 12 }}><IconBack width={16} height={16} />Community</Link>
      <form className="card card-lg form" onSubmit={submit}>
        <h1 style={{ fontSize: 24 }}>Nova diskusija</h1>
        {err && <Alert>{err}</Alert>}
        <label className="field"><span>Kategorija</span>
          <select className="select" name="category" defaultValue={params.get('kategorija') ?? ''} required>
            <option value="" disabled>Izaberi kategoriju</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
        <label className="field"><span>Naslov</span><input className="input" name="title" maxLength={160} required placeholder="Npr. Kako da odredim veličinu lota?" /></label>
        <label className="field"><span>Tekst</span><textarea className="textarea" name="body" maxLength={10000} required rows={8} placeholder="Opiši pitanje ili analizu…" /></label>
        <ImagePicker files={files} setFiles={setFiles} />
        <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={busy}>{busy ? 'Objavljujem…' : 'Objavi diskusiju'}</button>
      </form>
    </div>
  );
}

/* ── Tema sa odgovorima ───────────────────────────── */
export function ThreadPage() {
  const { id = '' } = useParams();
  const me = useMe();
  const nav = useNavigate();
  const toast = useToast();
  const isAdmin = me.role === 'admin';
  const [thread, setThread] = useState<Thread | null | undefined>(undefined);
  const [posts, setPosts] = useState<Post[]>([]);
  const [members, setMembers] = useState<Map<string, Member>>(new Map());
  const [liked, setLiked] = useState<Set<string>>(new Set());
  const [replyTo, setReplyTo] = useState<Post | null>(null);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<null | { title: string; run: () => Promise<void> }>(null);

  const load = useCallback(async () => {
    const [{ data: t }, { data: p }, { data: l }] = await Promise.all([
      supabase.from('forum_threads').select('*').eq('id', id).maybeSingle(),
      supabase.from('forum_posts').select('*').eq('thread_id', id).order('created_at'),
      supabase.from('forum_likes').select('thread_id, post_id').eq('user_id', me.id),
    ]);
    const th = t as Thread | null, ps = (p as Post[]) ?? [];
    setMembers(await loadMembers([th?.author_id ?? null, ...ps.map((x) => x.author_id)]));
    setThread(th); setPosts(ps);
    setLiked(new Set(((l ?? []) as { thread_id: string | null; post_id: string | null }[]).map((x) => x.thread_id ?? x.post_id!)));
  }, [id, me.id]);
  useEffect(() => { load(); }, [load]);

  const urls = useSignedUrls([...(thread?.image_paths ?? []), ...posts.flatMap((p) => p.image_paths)]);

  if (thread === undefined) return <div className="center-screen"><Spinner /></div>;
  if (thread === null) return <div className="card"><Empty title="Diskusija ne postoji">Možda je obrisana.<div style={{ marginTop: 12 }}><Link to="/community" className="btn">Nazad</Link></div></Empty></div>;

  const toggleLike = async (target: { thread_id?: string; post_id?: string }) => {
    const key = target.thread_id ?? target.post_id!;
    const on = liked.has(key);
    const col = target.thread_id ? 'thread_id' : 'post_id';
    const { error } = on
      ? await supabase.from('forum_likes').delete().eq('user_id', me.id).eq(col, key)
      : await supabase.from('forum_likes').insert({ user_id: me.id, ...target });
    if (error) return toast(errMsg(error), 'error');
    const next = new Set(liked); if (on) next.delete(key); else next.add(key); setLiked(next);
    const d = on ? -1 : 1;
    if (target.thread_id) setThread({ ...thread, like_count: thread.like_count + d });
    else setPosts(posts.map((p) => (p.id === key ? { ...p, like_count: p.like_count + d } : p)));
  };

  const reply = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    try {
      const image_paths = await uploadImages(files, me.id);
      const { error } = await supabase.from('forum_posts').insert({ thread_id: thread.id, parent_id: replyTo?.id ?? null, body: text.trim(), image_paths, author_id: me.id });
      if (error) throw error;
      setText(''); setFiles([]); setReplyTo(null); await load();
    } catch (e2) { toast(errMsg(e2), 'error'); }
    setBusy(false);
  };

  const removeFiles = (paths: string[]) => (paths.length ? supabase.storage.from(BUCKET).remove(paths) : Promise.resolve());
  const delThread = () => setConfirm({ title: 'Obrisati diskusiju?', run: async () => {
    const { error } = await supabase.from('forum_threads').delete().eq('id', thread.id);
    if (error) return toast(errMsg(error), 'error');
    await removeFiles(thread.image_paths); toast('Diskusija obrisana'); nav('/community');
  } });
  const delPost = (p: Post) => setConfirm({ title: 'Obrisati komentar?', run: async () => {
    const { error } = await supabase.from('forum_posts').delete().eq('id', p.id);
    if (error) return toast(errMsg(error), 'error');
    await removeFiles(p.image_paths); await load();
  } });
  const mod = async (patch: Partial<Thread>) => {
    const { error } = await supabase.from('forum_threads').update(patch).eq('id', thread.id);
    if (error) return toast(errMsg(error), 'error');
    setThread({ ...thread, ...patch });
  };

  const author = members.get(thread.author_id ?? '');
  const top = posts.filter((p) => !p.parent_id);
  const children = (pid: string) => posts.filter((p) => p.parent_id === pid);
  const canDel = (authorId: string | null) => isAdmin || authorId === me.id;

  const PostView = ({ p }: { p: Post }) => {
    const a = members.get(p.author_id ?? '');
    return (
      <article className="post">
        <Avatar name={a?.full_name ?? '?'} size="sm" />
        <div className="grow">
          <div className="row row-wrap" style={{ gap: 8 }}>
            <strong style={{ fontSize: 14 }}>{a?.full_name ?? 'Bivši član'}</strong>
            {a?.role === 'admin' && <span className="badge badge-green">Mentor</span>}
            <span className="dim tiny">{ago(p.created_at)}</span>
          </div>
          <p className="post-body" style={{ marginTop: 4 }}>{p.body}</p>
          <Images paths={p.image_paths} urls={urls} />
          <div className="row" style={{ marginTop: 8, gap: 8 }}>
            <button className="like" aria-pressed={liked.has(p.id)} onClick={() => toggleLike({ post_id: p.id })}><IconHeart />{p.like_count}</button>
            {!thread.is_locked && !p.parent_id && <button className="btn btn-ghost btn-sm" onClick={() => { setReplyTo(p); document.getElementById('reply')?.focus(); }}>Odgovori</button>}
            {canDel(p.author_id) && <button className="btn btn-ghost btn-sm" aria-label="Obriši komentar" onClick={() => delPost(p)}><IconTrash width={15} height={15} /></button>}
          </div>
          {!p.parent_id && children(p.id).length > 0 && (
            <div className="replies">{children(p.id).map((c) => <PostView key={c.id} p={c} />)}</div>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="page stack-lg" style={{ maxWidth: 860 }}>
      <Link to="/community" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }}><IconBack width={16} height={16} />Community</Link>
      <article className="card card-lg stack">
        <div className="row row-wrap" style={{ gap: 8 }}>
          {thread.is_pinned && <span className="badge badge-green"><IconPin width={12} height={12} />Istaknuto</span>}
          {thread.is_locked && <span className="badge"><IconLock width={12} height={12} />Zaključano</span>}
        </div>
        <h1 style={{ fontSize: 26 }}>{thread.title}</h1>
        <div className="row"><Avatar name={author?.full_name ?? '?'} size="sm" />
          <span className="small"><strong>{author?.full_name ?? 'Bivši član'}</strong> <span className="dim">· {ago(thread.created_at)}</span></span></div>
        <p className="post-body">{thread.body}</p>
        <Images paths={thread.image_paths} urls={urls} />
        <div className="row row-wrap" style={{ gap: 8, marginTop: 4 }}>
          <button className="like" aria-pressed={liked.has(thread.id)} onClick={() => toggleLike({ thread_id: thread.id })}><IconHeart />{thread.like_count}</button>
          <div className="grow" />
          {isAdmin && <>
            <button className="btn btn-sm" onClick={() => mod({ is_pinned: !thread.is_pinned })}><IconPin width={15} height={15} />{thread.is_pinned ? 'Ukloni isticanje' : 'Istakni'}</button>
            <button className="btn btn-sm" onClick={() => mod({ is_locked: !thread.is_locked })}><IconLock width={15} height={15} />{thread.is_locked ? 'Otključaj' : 'Zaključaj'}</button>
          </>}
          {canDel(thread.author_id) && <button className="btn btn-sm btn-danger" onClick={delThread}><IconTrash width={15} height={15} />Obriši</button>}
        </div>
      </article>

      <section className="stack-lg">
        <h2>{thread.reply_count} {thread.reply_count === 1 ? 'odgovor' : 'odgovora'}</h2>
        {top.map((p) => <PostView key={p.id} p={p} />)}
      </section>

      {thread.is_locked ? (
        <Alert kind="warn">Diskusija je zaključana i ne prima nove odgovore.</Alert>
      ) : (
        <form className="card card-lg form" onSubmit={reply}>
          {replyTo && <div className="spread small"><span className="muted">Odgovaraš: <strong>{members.get(replyTo.author_id ?? '')?.full_name ?? 'članu'}</strong></span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReplyTo(null)}>Otkaži</button></div>}
          <label htmlFor="reply" className="label">Tvoj odgovor</label>
          <textarea id="reply" className="textarea" value={text} onChange={(e) => setText(e.target.value)} maxLength={5000} placeholder="Napiši odgovor…" />
          <ImagePicker files={files} setFiles={setFiles} />
          <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={busy || !text.trim()}>{busy ? 'Šaljem…' : 'Pošalji odgovor'}</button>
        </form>
      )}
      {confirm && <Confirm title={confirm.title} text="Ova radnja se ne može poništiti." confirmLabel="Obriši" danger onConfirm={confirm.run} onClose={() => setConfirm(null)} />}
    </div>
  );
}
