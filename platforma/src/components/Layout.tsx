import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { ago } from '../lib/format';
import type { Notification } from '../lib/types';
import { Avatar, Logo, PageLoader } from './ui';
import {
  IconBell, IconBookmark, IconChat, IconGrid, IconHome, IconLogout, IconMenu, IconPlay, IconShield, IconSpark, IconUser, IconUsers,
} from './icons';

const NAV = [
  { to: '/dashboard', label: 'Dashboard', icon: IconHome },
  { to: '/edukacije', label: 'Edukacije', icon: IconPlay },
  { to: '/kategorije', label: 'Kategorije', icon: IconGrid },
  { to: '/asistent', label: 'AI Asistent', icon: IconSpark },
  { to: '/community', label: 'Community', icon: IconUsers },
  { to: '/sacuvano', label: 'Sačuvano', icon: IconBookmark },
  { to: '/profil', label: 'Moj profil', icon: IconUser },
];
const TABS = [NAV[0], NAV[1], NAV[3], NAV[4], NAV[6]];

/* ── Zaštita ruta ─────────────────────────────────── */
export function RequireMember({ admin = false }: { admin?: boolean }) {
  const { session, profile, loading, profileError, refresh, signOut } = useAuth();
  const loc = useLocation();
  if (session && !profile && profileError) return (
    <div className="center-screen" style={{ padding: 16 }}>
      <div className="card card-lg stack" style={{ maxWidth: 460 }}>
        <h2>Profil nije mogao da se učita</h2>
        <p className="muted small">Baza je odgovorila: <span className="mono">{profileError}</span></p>
        <div className="row row-wrap"><button className="btn btn-primary" onClick={refresh}>Pokušaj ponovo</button>
          <button className="btn" onClick={signOut}>Odjavi se</button></div>
      </div>
    </div>
  );
  if (loading || (session && !profile)) return <PageLoader />;
  if (!session) return <Navigate to="/prijava" replace state={{ from: loc.pathname + loc.search }} />;
  if (profile!.status === 'pending') return <Navigate to="/na-cekanju" replace />;
  if (profile!.status === 'blocked') return <Navigate to="/blokiran" replace />;
  if (admin && profile!.role !== 'admin') return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}

/* ── Obaveštenja ──────────────────────────────────── */
export function useNotifications() {
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const load = useCallback(async () => {
    const [{ data }, { count }] = await Promise.all([
      supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(8),
      supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null),
    ]);
    setItems((data as Notification[]) ?? []); setUnread(count ?? 0);
  }, []);
  const markAll = useCallback(async () => {
    await supabase.rpc('mark_notifications_read');
    setUnread(0); setItems((l) => l.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })));
  }, []);
  return { items, unread, load, markAll };
}

function Bell() {
  const { items, unread, load, markAll } = useNotifications();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { load(); }, [load, loc.pathname]);
  useEffect(() => { const t = setInterval(load, 60_000); return () => clearInterval(t); }, [load]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={box} style={{ position: 'relative' }}>
      <button className="icon-btn" aria-label={`Obaveštenja${unread ? `, ${unread} nepročitanih` : ''}`} aria-expanded={open}
        onClick={() => { setOpen(!open); if (!open && unread) setTimeout(markAll, 1500); }}>
        <IconBell />{unread > 0 && <span className="count">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="popover">
          <div className="spread" style={{ padding: '14px 16px', borderBottom: '1px solid var(--line)' }}>
            <h3>Obaveštenja</h3>
            <Link to="/obavestenja" className="small green" onClick={() => setOpen(false)}>Sva obaveštenja</Link>
          </div>
          <div style={{ maxHeight: 380, overflowY: 'auto', padding: 6 }}>
            {items.length === 0 && <p className="muted small" style={{ padding: 16 }}>Još nema obaveštenja.</p>}
            {items.map((n) => (
              <Link key={n.id} to={n.link || '/dashboard'} onClick={() => setOpen(false)} className={`notice ${n.read_at ? '' : 'unread'}`}>
                <span className="dot" style={{ marginTop: 7, opacity: n.read_at ? 0 : 1 }} />
                <span className="grow">
                  <span style={{ fontWeight: 600, display: 'block', fontSize: 14 }}>{n.title}</span>
                  {n.body && <span className="muted small" style={{ display: 'block' }}>{n.body}</span>}
                  <span className="dim tiny">{ago(n.created_at)}</span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Okvir ────────────────────────────────────────── */
export function Layout() {
  const { profile, signOut } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => { setDrawer(false); window.scrollTo(0, 0); }, [loc.pathname]);
  const isAdmin = profile?.role === 'admin';

  return (
    <div className="shell">
      <aside className={`sidebar ${drawer ? 'open' : ''}`} aria-label="Glavna navigacija">
        <Link to="/dashboard"><Logo /></Link>
        {NAV.map(({ to, label, icon: I }) => (
          <NavLink key={to} to={to} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><I />{label}</NavLink>
        ))}
        {isAdmin && (
          <>
            <div className="nav-sep" />
            <NavLink to="/admin" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><IconShield />Admin Panel</NavLink>
          </>
        )}
        <div className="sidebar-foot stack">
          <a href="../" className="nav-link"><IconChat />Javni sajt</a>
          <div className="row card" style={{ padding: 12 }}>
            <Avatar name={profile?.full_name || profile?.email || ''} />
            <div className="grow">
              <div style={{ fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{profile?.full_name || 'Član'}</div>
              <div className="dim tiny">{isAdmin ? 'Administrator' : 'Klijent'}</div>
            </div>
            <button className="icon-btn" aria-label="Odjavi se" title="Odjavi se" onClick={async () => { await signOut(); nav('/prijava'); }}>
              <IconLogout />
            </button>
          </div>
        </div>
      </aside>
      <div className={`drawer-bg ${drawer ? 'open' : ''}`} onClick={() => setDrawer(false)} aria-hidden="true" />

      <div className="main">
        <header className="topbar">
          <button className="icon-btn only-mobile" aria-label="Otvori meni" aria-expanded={drawer} onClick={() => setDrawer(true)}><IconMenu /></button>
          <Link to="/dashboard" className="only-mobile"><Logo sub={false} /></Link>
          <div className="grow" />
          <Link to="/asistent" className="btn btn-sm only-desktop"><IconSpark width={16} height={16} />Pitaj AI asistenta</Link>
          <Bell />
        </header>
        <main className="content" id="sadrzaj">
          <Outlet />
        </main>
      </div>

      <nav className="tabbar" aria-label="Brza navigacija">
        {TABS.map(({ to, label, icon: I }) => (
          <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : '')}><I />{label.replace('AI Asistent', 'AI').replace('Moj profil', 'Profil')}</NavLink>
        ))}
      </nav>
    </div>
  );
}
