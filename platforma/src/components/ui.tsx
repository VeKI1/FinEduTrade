import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { initials } from '../lib/format';

export function Logo({ sub = true }: { sub?: boolean }) {
  return (
    <span className="logo" aria-label="FinEdu Trade">
      <span className="logo-bars" aria-hidden="true"><i /><i /><i /></span>
      <span>
        <span className="logo-word">FinEdu<span>Trade</span></span>
        {sub && <span className="logo-sub">Akademija za članove</span>}
      </span>
    </span>
  );
}

export const Spinner = ({ label = 'Učitavanje…' }: { label?: string }) => (
  <span className="row" role="status"><span className="spinner" /><span className="sr-only">{label}</span></span>
);

export const PageLoader = () => <div className="center-screen"><Spinner /></div>;

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <h3>{title}</h3>
      {children && <div className="muted small" style={{ maxWidth: 440 }}>{children}</div>}
    </div>
  );
}

export function Avatar({ name, size = '' }: { name: string; size?: '' | 'sm' | 'lg' }) {
  // Boja zavisi od imena, ali uvek iz palete sajta
  const palette = ['#2fd35a', '#5b8def', '#f5b73b', '#c084fc', '#2dd4bf', '#fb7185'];
  const c = palette[[...(name || '?')].reduce((a, ch) => a + ch.charCodeAt(0), 0) % palette.length];
  return <span className={`avatar ${size ? 'avatar-' + size : ''}`} style={{ background: c }} aria-hidden="true">{initials(name)}</span>;
}

export const Progress = ({ value, label }: { value: number; label?: string }) => (
  <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)} aria-label={label}>
    <i style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
  </div>
);

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'ok' | 'warn'; children: ReactNode }) {
  return <div className={`alert alert-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>;
}

/* ── Toast ─────────────────────────────────────────── */
type Toast = { id: number; text: string; kind: 'ok' | 'error' };
const ToastCtx = createContext<(text: string, kind?: 'ok' | 'error') => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: 'ok' | 'error' = 'ok') => {
    const id = Date.now() + Math.random();
    setList((l) => [...l, { id, text, kind }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {list.map((t) => <div key={t.id} className={`toast toast-${t.kind}`}>{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}

/* ── Potvrda ───────────────────────────────────────── */
export function Confirm({ title, text, confirmLabel = 'Potvrdi', danger, onConfirm, onClose }: {
  title: string; text: ReactNode; confirmLabel?: string; danger?: boolean; onConfirm: () => Promise<void> | void; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal stack" role="dialog" aria-modal="true" aria-labelledby="confirm-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="confirm-title">{title}</h2>
        <div className="muted">{text}</div>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
          <button className="btn" onClick={onClose}>Otkaži</button>
          <button ref={ref} className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy}
            onClick={async () => { setBusy(true); try { await onConfirm(); onClose(); } finally { setBusy(false); } }}>
            {busy ? 'Sačekaj…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Debounce vrednosti (za pretragu). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
