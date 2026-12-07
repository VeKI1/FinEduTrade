import { HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import { AuthProvider, useAuth } from './lib/auth';
import { isConfigured } from './lib/supabase';
import { ToastProvider } from './components/ui';
import { Layout, RequireMember } from './components/Layout';
import { AccountState, ForgotPassword, Login, NewPassword, NotConfigured, Register } from './pages/auth/AuthPages';
import Dashboard from './pages/app/Dashboard';
import Library from './pages/app/Library';
import LessonPage from './pages/app/LessonPage';
import Assistant from './pages/app/Assistant';
import { Categories, CategoryPage, Notifications, Profile, Saved } from './pages/app/MemberPages';
import { Community, NewThread, ThreadPage } from './pages/app/Community';
import { AdminLessons, LessonEditor } from './pages/admin/AdminLessons';
import { AdminAI, AdminAnnouncements, AdminCategories, AdminForum, AdminHome, AdminLayout, AdminUsers } from './pages/admin/AdminPages';

/** Link iz emaila za reset lozinke vodi na ekran za novu lozinku. */
function RecoveryRedirect() {
  const { recovery } = useAuth();
  const nav = useNavigate();
  useEffect(() => { if (recovery) nav('/nova-lozinka', { replace: true }); }, [recovery, nav]);
  return null;
}

export default function App() {
  if (!isConfigured) return <HashRouter><NotConfigured /></HashRouter>;
  return (
    <HashRouter>
      <ToastProvider>
        <AuthProvider>
          <RecoveryRedirect />
          <Routes>
            <Route path="/prijava" element={<Login />} />
            <Route path="/registracija" element={<Register />} />
            <Route path="/zaboravljena-lozinka" element={<ForgotPassword />} />
            <Route path="/nova-lozinka" element={<NewPassword />} />
            <Route path="/na-cekanju" element={<AccountState kind="pending" />} />
            <Route path="/blokiran" element={<AccountState kind="blocked" />} />

            <Route element={<RequireMember />}>
              <Route element={<Layout />}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/edukacije" element={<Library />} />
                <Route path="/edukacije/:slug" element={<LessonPage />} />
                <Route path="/kategorije" element={<Categories />} />
                <Route path="/kategorije/:slug" element={<CategoryPage />} />
                <Route path="/asistent" element={<Assistant />} />
                <Route path="/community" element={<Community />} />
                <Route path="/community/nova" element={<NewThread />} />
                <Route path="/community/:id" element={<ThreadPage />} />
                <Route path="/sacuvano" element={<Saved />} />
                <Route path="/profil" element={<Profile />} />
                <Route path="/obavestenja" element={<Notifications />} />

                <Route element={<RequireMember admin />}>
                  <Route path="/admin" element={<AdminLayout />}>
                    <Route index element={<AdminHome />} />
                    <Route path="edukacije" element={<AdminLessons />} />
                    <Route path="edukacije/nova" element={<LessonEditor />} />
                    <Route path="edukacije/:id" element={<LessonEditor />} />
                    <Route path="kategorije" element={<AdminCategories />} />
                    <Route path="korisnici" element={<AdminUsers />} />
                    <Route path="forum" element={<AdminForum />} />
                    <Route path="obavestenja" element={<AdminAnnouncements />} />
                    <Route path="ai" element={<AdminAI />} />
                  </Route>
                </Route>
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </HashRouter>
  );
}
