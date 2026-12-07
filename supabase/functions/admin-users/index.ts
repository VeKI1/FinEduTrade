// Trajno uklanjanje korisničkog naloga (zahteva servisni ključ, zato ide preko servera).
// Odobravanje i blokiranje admin radi direktno u bazi (zaštićeno RLS pravilima).
import { handler, json, serviceClient, requireMember, readJson, HttpError, isUuid } from '../_shared/common.ts';

Deno.serve(handler(async (req) => {
  const db = serviceClient();
  const me = await requireMember(req, db, { admin: true });
  const { action, user_id } = await readJson<{ action?: unknown; user_id?: unknown }>(req);
  if (action !== 'delete') throw new HttpError(400, 'Nepoznata akcija.');
  if (!isUuid(user_id)) throw new HttpError(400, 'Neispravan korisnik.');
  if (user_id === me.id) throw new HttpError(400, 'Ne možeš da obrišeš sopstveni nalog.');

  const { data: target } = await db.from('profiles').select('id, role').eq('id', user_id).single();
  if (!target) throw new HttpError(404, 'Korisnik ne postoji.');
  if (target.role === 'admin') throw new HttpError(400, 'Drugog administratora prvo prebaci u klijenta.');

  // Slike koje je korisnik postavio na forum
  const { data: files } = await db.storage.from('forum-images').list(user_id, { limit: 1000 });
  if (files?.length) await db.storage.from('forum-images').remove(files.map((f) => `${user_id}/${f.name}`));

  const { error } = await db.auth.admin.deleteUser(user_id);
  if (error) throw new HttpError(500, 'Brisanje nije uspelo: ' + error.message);
  return json(req, { ok: true });
}));
