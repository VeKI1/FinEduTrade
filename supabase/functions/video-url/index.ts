// Vraća privremeni, potpisani link za video — samo aktivnim članovima.
// Bunny Stream: uključi "Token authentication" za biblioteku; link važi 4 sata.
import { handler, json, serviceClient, requireMember, readJson, HttpError, isUuid } from '../_shared/common.ts';

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function youtubeId(url: string): string | null {
  const m = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/.exec(url);
  return m ? m[1] : null;
}

Deno.serve(handler(async (req) => {
  const db = serviceClient();
  const me = await requireMember(req, db);
  const { lesson_id } = await readJson<{ lesson_id?: unknown }>(req);
  if (!isUuid(lesson_id)) throw new HttpError(400, 'Neispravna edukacija.');

  const { data: l } = await db.from('lessons').select('id, is_published, video_provider, video_id, video_url').eq('id', lesson_id).single();
  if (!l || (!l.is_published && me.role !== 'admin')) throw new HttpError(404, 'Edukacija ne postoji.');
  const { data: unlocked, error: lockErr } = await db.rpc('lesson_unlocked', { p_lesson: l.id, p_user: me.id });
  if (lockErr) throw lockErr;
  if (!unlocked) throw new HttpError(403, 'Ova sekcija je još zaključana. Prvo završi sve videe iz prethodne sekcije.');

  if (l.video_provider === 'bunny') {
    const lib = Deno.env.get('BUNNY_LIBRARY_ID'), key = Deno.env.get('BUNNY_TOKEN_KEY');
    if (!lib || !key) throw new HttpError(503, 'Video hosting još nije podešen (BUNNY_LIBRARY_ID / BUNNY_TOKEN_KEY).');
    if (!l.video_id) throw new HttpError(404, 'Video za ovu edukaciju još nije dodat.');
    const expires = Math.floor(Date.now() / 1000) + 4 * 3600;
    const token = await sha256Hex(key + l.video_id + expires);
    const url = `https://iframe.mediadelivery.net/embed/${encodeURIComponent(lib)}/${encodeURIComponent(l.video_id)}` +
      `?token=${token}&expires=${expires}&autoplay=false&preload=true&responsive=true`;
    return json(req, { type: 'bunny', url, expires });
  }

  if (!l.video_url) throw new HttpError(404, 'Video za ovu edukaciju još nije dodat.');
  const yt = youtubeId(l.video_url);
  if (yt) return json(req, { type: 'youtube', url: `https://www.youtube-nocookie.com/embed/${yt}?enablejsapi=1&rel=0` });
  return json(req, { type: 'file', url: l.video_url });
}));
