import { useEffect, useState } from 'react';
import AdminAuthGate from './components/AdminAuthGate';
import ConfirmationToastContainer from './components/ToastBanner';
import EventCmsPortal from './components/EventCmsPortal';
import HeroSection from './components/HeroSection';
import RegistrationForm from './components/RegistrationForm';
import SpeakersAndSchedule from './components/SpeakersAndSchedule';
import { logout } from './lib/workspaceAuth';

interface ToastMessage {
  id: number;
  type: 'success' | 'error';
  text: string;
}

export default function App() {
  const [activeView, setActiveView] = useState<'public' | 'cms'>('public');
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminEmail, setAdminEmail] = useState<string>('');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = (type: 'success' | 'error', text: string) => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3000);
  };

  // Validate active admin token if user re-enters CMS view
  useEffect(() => {
    if (activeView !== 'cms' || !adminToken) return;
    let active = true;
    fetch('/api/admin/session', {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
      .then((res) => {
        if (!res.ok && active) {
          setAdminToken(null);
          setAdminEmail('');
        }
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [activeView, adminToken]);

  const handleAdminAuthenticated = (token: string, email: string) => {
    setAdminToken(token);
    setAdminEmail(email);
    showToast('success', 'Admin session verified');
  };

  const handleLockCms = async () => {
    setAdminToken(null);
    setAdminEmail('');
    await logout().catch(() => null);
    setActiveView('public');
  };

  const handleSessionExpired = () => {
    setAdminToken(null);
    setAdminEmail('');
    showToast('error', 'Admin session expired. Please sign in again.');
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {activeView === 'public' ? (
        <main>
          <HeroSection onOpenCms={() => setActiveView('cms')} />
          <SpeakersAndSchedule />
          <RegistrationForm
            onRegistrationComplete={() =>
              showToast('success', 'Registration published successfully!')
            }
            onErrorToast={(msg) => showToast('error', msg)}
          />
        </main>
      ) : !adminToken ? (
        <AdminAuthGate
          onAuthenticated={handleAdminAuthenticated}
          onBackToPublic={() => setActiveView('public')}
        />
      ) : (
        <EventCmsPortal
          adminToken={adminToken}
          adminEmail={adminEmail}
          onBackToPublic={() => setActiveView('public')}
          onLockCms={handleLockCms}
          onSessionExpired={handleSessionExpired}
          onToast={showToast}
        />
      )}

      {/* Toast Notifications (3s timeout) */}
      <ConfirmationToastContainer
        toasts={toasts}
        onDismiss={(id) =>
          setToasts((prev) => prev.filter((item) => item.id !== id))
        }
      />
    </div>
  );
}
