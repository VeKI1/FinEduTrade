import { createClient, type SupabaseClient } from '@supabase/supabase-js';

declare global {
  interface Window { FINEDU_CONFIG?: { supabaseUrl?: string; supabaseAnonKey?: string } }
}

const cfg = window.FINEDU_CONFIG ?? {};
export const isConfigured = /^https?:\/\//.test(cfg.supabaseUrl ?? '') && (cfg.supabaseAnonKey ?? '').length > 20;

/** Adresa platforme (za linkove u emailovima): npr. https://veki1.github.io/FinEduTrade/app/ */
export const appUrl = window.location.origin + window.location.pathname;

export const supabase: SupabaseClient = isConfigured
  ? createClient(cfg.supabaseUrl!, cfg.supabaseAnonKey!, {
      auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : (null as unknown as SupabaseClient);

/** Poziv Edge funkcije sa čitljivom porukom greške. */
export async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let msg = 'Server nije dostupan. Pokušaj ponovo.';
    try {
      const ctx = (error as { context?: Response }).context;
      const j = ctx ? await ctx.json() : null;
      if (j?.error) msg = j.error;
    } catch { /* ostaje opšta poruka */ }
    throw new Error(msg);
  }
  return data as T;
}

/** Pretvara grešku iz baze u poruku na srpskom. */
export function errMsg(e: unknown): string {
  const m = (e as { message?: string })?.message ?? String(e);
  if (/Invalid login credentials/i.test(m)) return 'Pogrešan email ili lozinka.';
  if (/Email not confirmed/i.test(m)) return 'Email adresa još nije potvrđena. Proveri inbox (i spam).';
  if (/User already registered/i.test(m)) return 'Nalog sa ovom email adresom već postoji.';
  if (/Password should be at least/i.test(m)) return 'Lozinka je prekratka.';
  if (/rate limit|too many/i.test(m)) return 'Previše pokušaja. Sačekaj malo pa probaj ponovo.';
  if (/duplicate key.*slug/i.test(m)) return 'Taj URL naziv (slug) već postoji. Izaberi drugi.';
  if (/row-level security|permission denied/i.test(m)) return 'Nemaš dozvolu za ovu radnju.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Nema veze sa serverom. Proveri internet.';
  return m;
}
