import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Profile } from './types';

interface AuthState {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  profileError: string;
  recovery: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
  clearRecovery: () => void;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState('');
  const [recovery, setRecovery] = useState(() => new URLSearchParams(window.location.search).has('reset'));

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) { setProfile(null); setProfileError(''); return; }
    try {
      const { data, error } = await supabase.from('profiles').select('*').eq('id', s.user.id).single();
      if (error) throw error;
      setProfile(data as Profile); setProfileError('');
    } catch (e) {
      setProfile(null);
      setProfileError((e as { message?: string }).message || 'Profil nije učitan.');
    }
  }, []);

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!alive) return;
      setSession(data.session);
      await loadProfile(data.session);
      setLoading(false);
      // Posle potvrde emaila / reseta lozinke ukloni ?code=… iz adrese
      const q = new URLSearchParams(window.location.search);
      if (q.has('code') || q.has('reset') || q.has('confirmed')) {
        window.history.replaceState(null, '', window.location.pathname + (q.has('reset') ? '#/nova-lozinka' : window.location.hash));
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      setSession(s);
      // Odloženo da ne blokira Supabase callback
      setTimeout(() => { loadProfile(s); }, 0);
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, [loadProfile]);

  const value: AuthState = {
    session, profile, loading, profileError, recovery,
    refresh: () => loadProfile(session),
    signOut: async () => { await supabase.auth.signOut(); setProfile(null); },
    clearRecovery: () => setRecovery(false),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth van AuthProvider-a');
  return v;
}

export function useMe(): Profile {
  const { profile } = useAuth();
  if (!profile) throw new Error('Profil nije učitan');
  return profile;
}
