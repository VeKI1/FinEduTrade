import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { appUrl, errMsg, supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { Alert, Logo, PageLoader } from '../../components/ui';
import { IconCheck, IconClock, IconLock } from '../../components/icons';

function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-side">
        <a href="../"><Logo /></a>
        <svg className="chart" viewBox="0 0 600 220" preserveAspectRatio="none" aria-hidden="true">
          <polyline fill="none" stroke="#2fd35a" strokeWidth="2.5"
            points="0,180 50,170 100,175 150,140 200,150 250,110 300,120 350,80 400,95 450,60 500,70 550,35 600,40" />
          <polygon fill="rgba(47,211,90,0.07)" points="0,220 0,180 50,170 100,175 150,140 200,150 250,110 300,120 350,80 400,95 450,60 500,70 550,35 600,40 600,220" />
        </svg>
        <div className="stack" style={{ position: 'relative', maxWidth: 440 }}>
          <span className="kicker">Privatna trading akademija</span>
          <h2 style={{ fontSize: 30 }}>Uči. Trejduj. <span className="green">Rasti.</span></h2>
          <ul className="stack muted" style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}>
            {['Video edukacije od osnova do naprednih strategija', 'AI asistent koji pronalazi tačan deo snimka', 'Zajednica trejdera na srpskom'].map((t) => (
              <li key={t} className="row"><IconCheck width={18} height={18} className="green" />{t}</li>
            ))}
          </ul>
        </div>
        <p className="dim tiny" style={{ position: 'relative' }}>Trgovanje na finansijskim tržištima nosi visok rizik gubitka kapitala.</p>
      </aside>
      <div className="auth-panel">
        <div className="auth-box page">
          <a href="../" className="logo-mobile"><Logo sub={false} /></a>
          {children}
        </div>
      </div>
    </div>
  );
}

const PW_MIN = 8;

export function Login() {
  const { session, profile, loading } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as { state?: { from?: string } };
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (loading) return <PageLoader />;
  if (session && profile) return <Navigate to={loc.state?.from || '/dashboard'} replace />;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setErr('');
    const { error } = await supabase.auth.signInWithPassword({ email: String(f.get('email')).trim(), password: String(f.get('password')) });
    setBusy(false);
    if (error) return setErr(errMsg(error));
    nav(loc.state?.from || '/dashboard', { replace: true });
  }

  return (
    <AuthFrame>
      <h1>Dobrodošao nazad</h1>
      <p className="muted" style={{ marginBottom: 24 }}>Prijavi se na svoj nalog u akademiji.</p>
      <form className="form" onSubmit={submit} noValidate={false}>
        {err && <Alert>{err}</Alert>}
        <label className="field"><span>Email adresa</span>
          <input className="input" name="email" type="email" autoComplete="email" required placeholder="ime@primer.rs" />
        </label>
        <label className="field"><span className="spread">Lozinka <Link to="/zaboravljena-lozinka" className="green small">Zaboravio si lozinku?</Link></span>
          <input className="input" name="password" type="password" autoComplete="current-password" required minLength={6} />
        </label>
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Prijavljivanje…' : 'Prijavi se'}</button>
        <p className="muted small" style={{ textAlign: 'center' }}>Nemaš nalog? <Link to="/registracija" className="green">Otvori nalog</Link></p>
      </form>
    </AuthFrame>
  );
}

export function Register() {
  const { session, profile } = useAuth();
  const [err, setErr] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);
  if (session && profile) return <Navigate to="/dashboard" replace />;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get('name')).trim(), email = String(f.get('email')).trim();
    const pw = String(f.get('password')), pw2 = String(f.get('password2'));
    if (name.length < 2) return setErr('Unesi ime i prezime.');
    if (pw.length < PW_MIN) return setErr(`Lozinka mora imati najmanje ${PW_MIN} karaktera.`);
    if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return setErr('Lozinka treba da sadrži bar jedno slovo i jedan broj.');
    if (pw !== pw2) return setErr('Lozinke se ne poklapaju.');
    if (!f.get('terms')) return setErr('Potrebno je da prihvatiš uslove korišćenja.');
    setBusy(true); setErr('');
    const { data, error } = await supabase.auth.signUp({
      email, password: pw, options: { data: { full_name: name }, emailRedirectTo: appUrl + '?confirmed=1' },
    });
    setBusy(false);
    if (error) return setErr(errMsg(error));
    // Supabase ne otkriva postoji li nalog: prazne identities znači da email već postoji
    if (data.user && data.user.identities?.length === 0) return setErr('Nalog sa ovom email adresom već postoji. Prijavi se ili resetuj lozinku.');
    setSentTo(email);
  }

  if (sentTo) return (
    <AuthFrame>
      <div className="empty-icon" style={{ marginTop: 24 }}><IconCheck /></div>
      <h1>Proveri email</h1>
      <p className="muted">Poslali smo link za potvrdu na <strong style={{ color: 'var(--text)' }}>{sentTo}</strong>.
        Posle potvrde, administrator pregleda i odobrava nalog — dobićeš pristup čim bude odobren.</p>
      <Link to="/prijava" className="btn" style={{ marginTop: 20 }}>Nazad na prijavu</Link>
    </AuthFrame>
  );

  return (
    <AuthFrame>
      <h1>Otvori nalog</h1>
      <p className="muted" style={{ marginBottom: 24 }}>Registracija je besplatna. Pristup edukacijama dobijaš kad administrator odobri nalog.</p>
      <form className="form" onSubmit={submit}>
        {err && <Alert>{err}</Alert>}
        <label className="field"><span>Ime i prezime</span><input className="input" name="name" autoComplete="name" required maxLength={80} /></label>
        <label className="field"><span>Email adresa</span><input className="input" name="email" type="email" autoComplete="email" required /></label>
        <div className="form-row">
          <label className="field"><span>Lozinka</span><input className="input" name="password" type="password" autoComplete="new-password" required minLength={PW_MIN} /></label>
          <label className="field"><span>Ponovi lozinku</span><input className="input" name="password2" type="password" autoComplete="new-password" required minLength={PW_MIN} /></label>
        </div>
        <p className="hint">Najmanje {PW_MIN} karaktera, bar jedno slovo i jedan broj.</p>
        <label className="check"><input type="checkbox" name="terms" required />
          <span>Prihvatam <a href="../#/" className="green">uslove korišćenja</a> i razumem da trgovanje nosi rizik gubitka kapitala.</span>
        </label>
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Pravim nalog…' : 'Otvori nalog'}</button>
        <p className="muted small" style={{ textAlign: 'center' }}>Već imaš nalog? <Link to="/prijava" className="green">Prijavi se</Link></p>
      </form>
    </AuthFrame>
  );
}

export function ForgotPassword() {
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setErr('');
    const email = String(new FormData(e.currentTarget).get('email')).trim();
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: appUrl + '?reset=1' });
    setBusy(false);
    if (error) return setErr(errMsg(error));
    setSent(true);
  }
  return (
    <AuthFrame>
      <h1>Zaboravljena lozinka</h1>
      {sent ? (
        <>
          <Alert kind="ok">Ako nalog sa tom adresom postoji, poslali smo link za novu lozinku. Otvori ga u ovom istom pregledaču.</Alert>
          <Link to="/prijava" className="btn" style={{ marginTop: 16 }}>Nazad na prijavu</Link>
        </>
      ) : (
        <form className="form" onSubmit={submit} style={{ marginTop: 16 }}>
          <p className="muted">Unesi email adresu naloga i poslaćemo ti link za postavljanje nove lozinke.</p>
          {err && <Alert>{err}</Alert>}
          <label className="field"><span>Email adresa</span><input className="input" name="email" type="email" required autoComplete="email" /></label>
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Šaljem…' : 'Pošalji link'}</button>
          <Link to="/prijava" className="muted small" style={{ textAlign: 'center' }}>Nazad na prijavu</Link>
        </form>
      )}
    </AuthFrame>
  );
}

export function NewPassword() {
  const { session, loading, clearRecovery } = useAuth();
  const nav = useNavigate();
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (loading) return <PageLoader />;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const pw = String(f.get('password'));
    if (pw.length < PW_MIN || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return setErr(`Najmanje ${PW_MIN} karaktera, bar jedno slovo i jedan broj.`);
    if (pw !== String(f.get('password2'))) return setErr('Lozinke se ne poklapaju.');
    setBusy(true); setErr('');
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setErr(errMsg(error));
    clearRecovery();
    nav('/dashboard', { replace: true });
  }
  return (
    <AuthFrame>
      <h1>Nova lozinka</h1>
      {!session ? (
        <>
          <Alert kind="warn">Link je istekao ili je otvoren u drugom pregledaču. Zatraži novi link.</Alert>
          <Link to="/zaboravljena-lozinka" className="btn" style={{ marginTop: 16 }}>Zatraži novi link</Link>
        </>
      ) : (
        <form className="form" onSubmit={submit} style={{ marginTop: 16 }}>
          {err && <Alert>{err}</Alert>}
          <label className="field"><span>Nova lozinka</span><input className="input" name="password" type="password" autoComplete="new-password" required /></label>
          <label className="field"><span>Ponovi lozinku</span><input className="input" name="password2" type="password" autoComplete="new-password" required /></label>
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Čuvam…' : 'Sačuvaj lozinku'}</button>
        </form>
      )}
    </AuthFrame>
  );
}

export function AccountState({ kind }: { kind: 'pending' | 'blocked' }) {
  const { session, profile, loading, signOut, refresh } = useAuth();
  const [checking, setChecking] = useState(false);
  if (loading) return <PageLoader />;
  if (!session) return <Navigate to="/prijava" replace />;
  if (profile?.status === 'active') return <Navigate to="/dashboard" replace />;
  return (
    <AuthFrame>
      <div className="empty-icon" style={{ marginTop: 24 }}>{kind === 'pending' ? <IconClock /> : <IconLock />}</div>
      {kind === 'pending' ? (
        <>
          <h1>Nalog čeka odobrenje</h1>
          <p className="muted">Hvala na registraciji, {profile?.full_name || 'trejderu'}! Administrator pregleda nove naloge i
            odobrava pristup edukacijama. Dobićeš pristup čim nalog bude odobren.</p>
        </>
      ) : (
        <>
          <h1>Nalog je blokiran</h1>
          <p className="muted">Pristup ovom nalogu je privremeno onemogućen. Ako misliš da je u pitanju greška, javi nam se preko kontakt stranice.</p>
        </>
      )}
      <div className="row row-wrap" style={{ marginTop: 20 }}>
        {kind === 'pending' && (
          <button className="btn btn-primary" disabled={checking} onClick={async () => { setChecking(true); await refresh(); setChecking(false); }}>
            {checking ? 'Proveravam…' : 'Proveri ponovo'}
          </button>
        )}
        <a href="../#/kontakt" className="btn">Kontakt</a>
        <button className="btn btn-ghost" onClick={signOut}>Odjavi se</button>
      </div>
    </AuthFrame>
  );
}

export function NotConfigured() {
  return (
    <AuthFrame>
      <h1>Platforma još nije povezana</h1>
      <p className="muted" style={{ marginTop: 8 }}>Kod platforme je postavljen, ali još nije povezan sa bazom podataka. Administrator treba da:</p>
      <ol className="muted stack" style={{ paddingLeft: 20, marginTop: 16 }}>
        <li>napravi Supabase projekat i pokrene SQL fajlove iz foldera <code>supabase/migrations</code>,</li>
        <li>upiše <em>Project URL</em> i <em>anon public</em> ključ u fajl <code>app/config.js</code>.</li>
      </ol>
      <p className="muted small" style={{ marginTop: 12 }}>Detaljno uputstvo je u fajlu <code>PLATFORMA.md</code> u repozitorijumu.</p>
      <a href="../" className="btn" style={{ marginTop: 20 }}>Nazad na sajt</a>
    </AuthFrame>
  );
}
