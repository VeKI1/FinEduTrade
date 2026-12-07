// Zajedničko za sve Edge Functions: CORS, odgovori, provera korisnika.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const allowed = (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export function cors(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const ok = allowed.length === 0 || allowed.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? (origin || '*') : allowed[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });
}

export function serviceClient(): SupabaseClient {
  // Novi Supabase ključevi (sb_secret_…) ili stari service_role — šta god projekat ima
  const key = Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!key) throw new HttpError(503, 'Server nije podešen (nedostaje SUPABASE_SECRET_KEY).');
  return createClient(Deno.env.get('SUPABASE_URL')!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface Caller { id: string; role: 'admin' | 'client'; status: string; full_name: string }

/** Proverava JWT iz zaglavlja i vraća profil. Baca 401/403 ako nalog nije aktivan. */
export async function requireMember(req: Request, db: SupabaseClient, opts: { admin?: boolean } = {}): Promise<Caller> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'Prijavi se da bi nastavio.');
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'Sesija je istekla. Prijavi se ponovo.');
  const { data: p } = await db.from('profiles').select('id, role, status, full_name').eq('id', data.user.id).single();
  if (!p || p.status !== 'active') throw new HttpError(403, 'Tvoj nalog nije aktivan.');
  if (opts.admin && p.role !== 'admin') throw new HttpError(403, 'Samo administrator može ovo da uradi.');
  return p as Caller;
}

export async function readJson<T>(req: Request): Promise<T> {
  try { return await req.json() as T; } catch { throw new HttpError(400, 'Neispravan zahtev.'); }
}

export function handler(fn: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
    if (req.method !== 'POST') return json(req, { error: 'Dozvoljen je samo POST.' }, 405);
    try {
      return await fn(req);
    } catch (e) {
      if (e instanceof HttpError) return json(req, { error: e.message }, e.status);
      console.error(e);
      return json(req, { error: 'Greška na serveru. Pokušaj ponovo.' }, 500);
    }
  };
}

export const isUuid = (s: unknown): s is string =>
  typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
