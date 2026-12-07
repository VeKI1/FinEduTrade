// Pozivi OpenAI API-ja. Ključ postoji samo ovde, na serveru (Supabase secret OPENAI_API_KEY).
import { HttpError } from './common.ts';

export const EMBED_MODEL = Deno.env.get('OPENAI_EMBED_MODEL') ?? 'text-embedding-3-small'; // 1536 dimenzija
export const CHAT_MODEL = Deno.env.get('OPENAI_CHAT_MODEL') ?? 'gpt-4o-mini';
const BASE_URL = (Deno.env.get('OPENAI_BASE_URL') ?? 'https://api.openai.com/v1').replace(/\/$/, '');

async function call(path: string, body: unknown): Promise<any> {
  const key = Deno.env.get('OPENAI_API_KEY');
  if (!key) throw new HttpError(503, 'AI asistent još nije podešen (nedostaje OPENAI_API_KEY).');
  const res = await fetch(`${BASE_URL}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.text();
    console.error('OpenAI', res.status, detail.slice(0, 500));
    if (res.status === 429) throw new HttpError(503, 'AI servis je trenutno preopterećen ili je kredit potrošen. Pokušaj kasnije.');
    throw new HttpError(502, 'AI servis nije odgovorio. Pokušaj ponovo.');
  }
  return res.json();
}

export async function embed(inputs: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < inputs.length; i += 64) {
    const r = await call('embeddings', { model: EMBED_MODEL, input: inputs.slice(i, i + 64), dimensions: 1536 });
    for (const d of r.data.sort((a: any, b: any) => a.index - b.index)) out.push(d.embedding);
  }
  return out;
}

export async function chat(messages: { role: string; content: string }[], schema?: { name: string; schema: unknown }, temperature = 0.2): Promise<string> {
  const r = await call('chat/completions', {
    model: CHAT_MODEL,
    temperature,
    messages,
    ...(schema ? { response_format: { type: 'json_schema', json_schema: { name: schema.name, strict: true, schema: schema.schema } } } : {}),
  });
  return r.choices?.[0]?.message?.content ?? '';
}
