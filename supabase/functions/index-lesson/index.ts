// Indeksiranje edukacije za AI: transkript → delovi sa vremenom → embeddings → pgvector.
// Poziva ga admin panel automatski posle svakog čuvanja edukacije.
import { handler, json, serviceClient, requireMember, readJson, HttpError, isUuid } from '../_shared/common.ts';
import { embed } from '../_shared/openai.ts';
import { parseTranscript, chunkSegments, formatTime } from '../_shared/transcript.ts';

Deno.serve(handler(async (req) => {
  const db = serviceClient();
  await requireMember(req, db, { admin: true });
  const { lesson_id } = await readJson<{ lesson_id?: unknown }>(req);
  if (!isUuid(lesson_id)) throw new HttpError(400, 'Neispravna edukacija.');

  const { data: lesson } = await db.from('lessons')
    .select('id, title, transcript, duration_sec, categories(name)').eq('id', lesson_id).single();
  if (!lesson) throw new HttpError(404, 'Edukacija ne postoji.');

  const setStatus = (index_status: string, index_error: string | null = null) =>
    db.from('lessons').update({ index_status, index_error, indexed_at: index_status === 'ok' ? new Date().toISOString() : null }).eq('id', lesson.id);

  const segments = parseTranscript(lesson.transcript, lesson.duration_sec);
  const chunks = chunkSegments(segments, lesson.duration_sec);
  if (!chunks.length) {
    await db.from('lesson_chunks').delete().eq('lesson_id', lesson.id);
    await setStatus('none');
    return json(req, { chunks: 0 });
  }

  try {
    const category = (lesson as any).categories?.name ?? '';
    const vectors = await embed(chunks.map((c) =>
      `Edukacija: ${lesson.title}\nKategorija: ${category}\nDeo: ${formatTime(c.start)}–${formatTime(c.end)}\n${c.text}`));
    const rows = chunks.map((c, i) => ({
      lesson_id: lesson.id, chunk_index: c.index, start_sec: c.start, end_sec: c.end,
      content: c.text, embedding: JSON.stringify(vectors[i]),
    }));
    const del = await db.from('lesson_chunks').delete().eq('lesson_id', lesson.id);
    if (del.error) throw del.error;
    for (let i = 0; i < rows.length; i += 100) {
      const ins = await db.from('lesson_chunks').insert(rows.slice(i, i + 100));
      if (ins.error) throw ins.error;
    }
    await setStatus('ok');
    return json(req, { chunks: rows.length });
  } catch (e) {
    const msg = e instanceof HttpError ? e.message : 'Indeksiranje nije uspelo.';
    await setStatus('error', msg);
    throw e instanceof HttpError ? e : new HttpError(500, msg);
  }
}));
