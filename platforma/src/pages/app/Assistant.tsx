import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { callFunction, supabase } from '../../lib/supabase';
import { formatTime, minutes } from '../../lib/format';
import type { AiConversation, AiMessage, AiSource } from '../../lib/types';
import { useToast } from '../../components/ui';
import { IconPlus, IconSend, IconSpark, IconTrash } from '../../components/icons';

const SUGGESTIONS = ['Šta je lot u tradingu?', 'Kako da postavim stop loss?', 'Koja je razlika između pipa i spreda?', 'Kako da upravljam rizikom?'];

interface Reply { conversation_id: string; answer: string; answered: boolean; sources: AiSource[]; remaining_today: number | null }

function SourceCard({ s }: { s: AiSource }) {
  return (
    <div className="source">
      <dl>
        <dt>EDUKACIJA</dt><dd style={{ fontWeight: 600 }}>{s.title}</dd>
        <dt>VIDEO</dt><dd className="mono">{minutes(s.duration_sec)}</dd>
        <dt>PREPORUČENI DEO</dt><dd className="mono green">{formatTime(s.start_sec)} – {formatTime(s.end_sec)}</dd>
      </dl>
      <Link to={`/edukacije/${s.slug}?t=${s.start_sec}`} className="btn btn-primary btn-sm" style={{ justifySelf: 'start', marginTop: 6 }}>POGLEDAJ EDUKACIJU</Link>
    </div>
  );
}

export default function Assistant() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [convs, setConvs] = useState<AiConversation[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<AiMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const auto = useRef(false);

  const loadConvs = useCallback(async () => {
    const { data } = await supabase.from('ai_conversations').select('id, title, updated_at').order('updated_at', { ascending: false }).limit(50);
    setConvs((data as AiConversation[]) ?? []);
  }, []);
  useEffect(() => { loadConvs(); }, [loadConvs]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [msgs, busy]);

  const open = async (id: string) => {
    setActive(id);
    const { data } = await supabase.from('ai_messages').select('id, role, content, sources, answered, created_at').eq('conversation_id', id).order('created_at');
    setMsgs((data as AiMessage[]) ?? []);
  };

  const send = useCallback(async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setInput(''); setBusy(true);
    setMsgs((m) => [...m, { role: 'user', content: q, sources: [] }]);
    try {
      const r = await callFunction<Reply>('ai-chat', { message: q, conversation_id: active });
      setMsgs((m) => [...m, { role: 'assistant', content: r.answer, sources: r.sources, answered: r.answered }]);
      setRemaining(r.remaining_today);
      if (!active) { setActive(r.conversation_id); loadConvs(); }
    } catch (e) {
      setMsgs((m) => m.slice(0, -1)); setInput(q);
      toast((e as Error).message, 'error');
    } finally { setBusy(false); }
  }, [active, busy, loadConvs, toast]);

  // Pitanje iz dashboarda ili sa stranice edukacije (?q=…)
  useEffect(() => {
    const q = params.get('q');
    if (q && !auto.current) { auto.current = true; setParams({}, { replace: true }); send(q); }
  }, [params, send, setParams]);

  const remove = async (id: string) => {
    await supabase.from('ai_conversations').delete().eq('id', id);
    if (active === id) { setActive(null); setMsgs([]); }
    loadConvs();
  };
  const submit = (e: FormEvent) => { e.preventDefault(); send(input); };

  return (
    <div className="page">
      <div className="ai">
        <aside className="ai-list-wrap stack" style={{ minHeight: 0 }}>
          <button className="btn btn-primary btn-block" onClick={() => { setActive(null); setMsgs([]); }}><IconPlus width={16} height={16} />Novi razgovor</button>
          <div className="ai-list" aria-label="Prethodni razgovori">
            {convs.map((c) => (
              <div key={c.id} className="row" style={{ gap: 2 }}>
                <button className="grow" aria-current={active === c.id} onClick={() => open(c.id)} title={c.title}>{c.title}</button>
                <button className="btn btn-ghost btn-sm btn-icon" aria-label={`Obriši razgovor ${c.title}`} onClick={() => remove(c.id)}><IconTrash width={15} height={15} /></button>
              </div>
            ))}
            {convs.length === 0 && <p className="dim small" style={{ padding: 8 }}>Tvoji razgovori će biti ovde.</p>}
          </div>
        </aside>

        <section className="ai-chat" aria-label="Razgovor sa AI asistentom">
          <div className="ai-msgs" aria-live="polite">
            {msgs.length === 0 && (
              <div className="stack" style={{ margin: 'auto', maxWidth: 560, textAlign: 'center', alignItems: 'center' }}>
                <div className="msg-ai-icon" style={{ width: 52, height: 52, borderRadius: 16 }}><IconSpark width={26} height={26} /></div>
                <h1 style={{ fontSize: 26 }}>AI trading asistent</h1>
                <p className="muted">Odgovara isključivo na osnovu edukacija na platformi i vodi te na tačan deo snimka gde se tema objašnjava.
                  Ako odgovor nije u edukacijama, iskreno će ti reći.</p>
                <div className="row row-wrap" style={{ justifyContent: 'center', marginTop: 8 }}>
                  {SUGGESTIONS.map((s) => <button key={s} className="chip" onClick={() => send(s)}>{s}</button>)}
                </div>
              </div>
            )}
            {msgs.map((m, i) => m.role === 'user' ? (
              <div key={i} className="msg msg-user"><div className="msg-bubble">{m.content}</div></div>
            ) : (
              <div key={i} className="msg">
                <div className="msg-ai-icon"><IconSpark width={17} height={17} /></div>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="msg-bubble">{m.content}</div>
                  {m.sources?.length > 0 && <div className="stack" style={{ gap: 0 }}>{m.sources.map((s) => <SourceCard key={s.lesson_id} s={s} />)}</div>}
                </div>
              </div>
            ))}
            {busy && <div className="msg"><div className="msg-ai-icon"><IconSpark width={17} height={17} /></div>
              <div className="msg-bubble typing" aria-label="Asistent piše"><i /><i /><i /></div></div>}
            <div ref={end} />
          </div>
          <form className="ai-input" onSubmit={submit}>
            <label htmlFor="ai-q" className="sr-only">Tvoje pitanje</label>
            <textarea id="ai-q" className="textarea grow" rows={1} value={input} maxLength={1000} placeholder="Postavi pitanje o tradingu…"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }} />
            <button className="btn btn-primary btn-icon" disabled={busy || !input.trim()} aria-label="Pošalji"><IconSend width={18} height={18} /></button>
          </form>
          {remaining !== null && <p className="dim tiny" style={{ padding: '0 14px 10px', background: 'var(--bg-2)' }}>Preostalo pitanja danas: {remaining}</p>}
        </section>
      </div>
    </div>
  );
}
