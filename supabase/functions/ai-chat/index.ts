// AI trading asistent: odgovara SAMO na osnovu transkripata edukacija (RAG).
import { handler, json, serviceClient, requireMember, readJson, HttpError, isUuid } from '../_shared/common.ts';
import { embed, chat } from '../_shared/openai.ts';
import { formatTime } from '../_shared/transcript.ts';

const DAILY_LIMIT = Number(Deno.env.get('AI_DAILY_LIMIT') ?? 40);
const PER_MINUTE = Number(Deno.env.get('AI_PER_MINUTE') ?? 6);
const MIN_SIMILARITY = Number(Deno.env.get('AI_MIN_SIMILARITY') ?? 0.3);
const NO_INFO = 'Nemam dovoljno informacija u edukacijama na platformi da odgovorim na ovo pitanje. ' +
  'Pokušaj da ga postaviš drugačije ili ga postavi u Community delu, gde mentor i članovi mogu da pomognu.';

const SYSTEM = `Ti si AI asistent FinEdu Trade akademije. Odgovaraš na srpskom jeziku (latinica), jasno i kratko, kao mentor početniku.

PRAVILA — obavezna:
1. Odgovaraš ISKLJUČIVO na osnovu numerisanih isečaka iz edukacija koje dobiješ u poruci. Ne koristiš svoje opšte znanje.
2. Ako isečci ne sadrže odgovor, postavi "answered" na false i u "answer" iskreno reci da u edukacijama nema dovoljno informacija.
3. Ne izmišljaj brojeve, primere, strategije ni nazive edukacija koji se ne pojavljuju u isečcima.
4. U "sources" upiši brojeve isečaka iz kojih je odgovor zaista izveden (najvažniji prvi). Ne piši [1], [2] u samom tekstu odgovora.
5. Ne daješ finansijske savete ni preporuke za konkretne kupovine i prodaje; objašnjavaš pojmove i ono što edukacije uče.
6. Odgovor neka ima 2–6 rečenica; na kraju ne nabrajaš izvore (prikazuju se posebno).`;

const ANSWER_SCHEMA = {
  name: 'odgovor',
  schema: {
    type: 'object', additionalProperties: false, required: ['answer', 'sources', 'answered'],
    properties: {
      answer: { type: 'string' },
      sources: { type: 'array', items: { type: 'integer' } },
      answered: { type: 'boolean' },
    },
  },
};

interface Match { chunk_id: number; lesson_id: string; lesson_title: string; lesson_slug: string; duration_sec: number; start_sec: number; end_sec: number; content: string; similarity: number }

Deno.serve(handler(async (req) => {
  const db = serviceClient();
  const me = await requireMember(req, db);
  const body = await readJson<{ message?: unknown; conversation_id?: unknown }>(req);
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (message.length < 2) throw new HttpError(400, 'Napiši pitanje.');
  if (message.length > 1000) throw new HttpError(400, 'Pitanje je predugačko (najviše 1000 znakova).');

  // Ograničenje zloupotrebe
  const dayStart = new Date(); dayStart.setUTCHours(0, 0, 0, 0);
  const minuteAgo = new Date(Date.now() - 60_000);
  const [{ count: today }, { count: lastMinute }] = await Promise.all([
    db.from('ai_messages').select('id', { count: 'exact', head: true }).eq('user_id', me.id).eq('role', 'user').gte('created_at', dayStart.toISOString()),
    db.from('ai_messages').select('id', { count: 'exact', head: true }).eq('user_id', me.id).eq('role', 'user').gte('created_at', minuteAgo.toISOString()),
  ]);
  if (me.role !== 'admin' && (today ?? 0) >= DAILY_LIMIT) throw new HttpError(429, `Iskoristio si dnevni limit od ${DAILY_LIMIT} pitanja. Limit se resetuje u ponoć (UTC).`);
  if ((lastMinute ?? 0) >= PER_MINUTE) throw new HttpError(429, 'Previše pitanja u kratkom roku. Sačekaj minut.');

  // Razgovor
  let conversationId: string;
  let history: { role: string; content: string }[] = [];
  if (body.conversation_id != null) {
    if (!isUuid(body.conversation_id)) throw new HttpError(400, 'Neispravan razgovor.');
    const { data: conv } = await db.from('ai_conversations').select('id').eq('id', body.conversation_id).eq('user_id', me.id).single();
    if (!conv) throw new HttpError(404, 'Razgovor ne postoji.');
    conversationId = conv.id;
    const { data: past } = await db.from('ai_messages').select('role, content').eq('conversation_id', conversationId)
      .order('created_at', { ascending: false }).limit(8);
    history = (past ?? []).reverse().map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }));
  } else {
    const { data: conv, error } = await db.from('ai_conversations')
      .insert({ user_id: me.id, title: message.slice(0, 70) }).select('id').single();
    if (error || !conv) throw new HttpError(500, 'Razgovor nije napravljen.');
    conversationId = conv.id;
  }

  // Pitanje u kontekstu razgovora → samostalno pitanje za pretragu
  let searchQuery = message;
  if (history.length) {
    searchQuery = (await chat([
      { role: 'system', content: 'Preformuliši poslednje pitanje korisnika u jedno samostalno pitanje na srpskom, tako da bude razumljivo bez prethodnog razgovora. Vrati samo pitanje.' },
      ...history,
      { role: 'user', content: message },
    ], undefined, 0)).trim().slice(0, 500) || message;
  }

  const [vector] = await embed([searchQuery]);
  const { data: found, error: matchErr } = await db.rpc('match_lesson_chunks', {
    query_embedding: JSON.stringify(vector), match_count: 8, min_similarity: MIN_SIMILARITY,
  });
  if (matchErr) throw matchErr;
  const matches = (found ?? []) as Match[];

  let answer = NO_INFO, answered = false, usedIdx: number[] = [];
  if (matches.length) {
    const excerpts = matches.map((m, i) =>
      `[${i + 1}] Edukacija: „${m.lesson_title}“ · deo ${formatTime(m.start_sec)}–${formatTime(m.end_sec)}\n${m.content}`).join('\n\n');
    const raw = await chat([
      { role: 'system', content: SYSTEM },
      ...history,
      { role: 'user', content: `Pitanje: ${message}\n\nIsečci iz edukacija:\n\n${excerpts}` },
    ], ANSWER_SCHEMA);
    try {
      const parsed = JSON.parse(raw);
      answered = parsed.answered === true;
      answer = String(parsed.answer || '').trim() || NO_INFO;
      usedIdx = (parsed.sources as number[]).filter((n) => Number.isInteger(n) && n >= 1 && n <= matches.length);
    } catch { /* ostaje NO_INFO */ }
    if (!answered || !usedIdx.length) { answered = false; usedIdx = []; if (!answer || answer.length < 10) answer = NO_INFO; }
  }

  // Izvori: grupisano po edukaciji, interval od prvog do poslednjeg korišćenog dela
  const byLesson = new Map<string, { lesson_id: string; title: string; slug: string; duration_sec: number; start_sec: number; end_sec: number }>();
  for (const i of usedIdx) {
    const m = matches[i - 1];
    const s = byLesson.get(m.lesson_id);
    if (s) { s.start_sec = Math.min(s.start_sec, m.start_sec); s.end_sec = Math.max(s.end_sec, m.end_sec); }
    else byLesson.set(m.lesson_id, { lesson_id: m.lesson_id, title: m.lesson_title, slug: m.lesson_slug, duration_sec: m.duration_sec, start_sec: m.start_sec, end_sec: m.end_sec });
  }
  const sources = [...byLesson.values()].slice(0, 3);
  // Za statistiku: tema = edukacija iz koje je odgovor (ili najbliža, ako odgovora nema)
  const topic = sources[0]?.lesson_id ?? matches[0]?.lesson_id ?? null;

  const { error: insErr } = await db.from('ai_messages').insert([
    // Svi redovi moraju imati ista polja (inače PostgREST upisuje NULL umesto podrazumevane vrednosti)
    { conversation_id: conversationId, user_id: me.id, role: 'user', content: message, sources: [], topic_lesson_id: null, answered: null },
    { conversation_id: conversationId, user_id: me.id, role: 'assistant', content: answer, sources, topic_lesson_id: topic, answered },
  ]);
  if (insErr) throw insErr;
  await db.from('ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', conversationId);

  return json(req, {
    conversation_id: conversationId, answer, answered, sources,
    remaining_today: me.role === 'admin' ? null : Math.max(DAILY_LIMIT - (today ?? 0) - 1, 0),
  });
}));
