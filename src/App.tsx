import { useCallback, useEffect, useState } from 'react';
import AdminAuthGate from './components/AdminAuthGate';
import ConfirmationToastContainer from './components/ToastBanner';
import EventCmsPortal from './components/EventCmsPortal';
import HeroSection from './components/HeroSection';
import RegistrationForm from './components/RegistrationForm';
import SpeakersAndSchedule from './components/SpeakersAndSchedule';
import { INITIAL_EVENTS, selectActiveHeroEvent } from './data/eventContent';
import { SpreadsheetMetadata } from './lib/googleWorkspaceApi';
import { logout } from './lib/workspaceAuth';
import { EventRecord } from './types/event';

interface ToastMessage {
  id: number;
  type: 'success' | 'error';
  text: string;
}

export default function App() {
  const [activeView, setActiveView] = useState<'public' | 'cms'>('public');
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminEmail, setAdminEmail] = useState<string>('');
  const [publicEvents, setPublicEvents] = useState<EventRecord[]>(INITIAL_EVENTS);

  // Keep connected Google Sheet metadata alive across CMS <-> Registration Site switches
  const [sheetInput, setSheetInput] = useState('');
  const [sheetMeta, setSheetMeta] = useState<SpreadsheetMetadata | null>(null);
  const [selectedTabTitle, setSelectedTabTitle] = useState('');
  const [sheetPreviewRows, setSheetPreviewRows] = useState<string[][]>([]);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = (type: 'success' | 'error', text: string) => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3000);
  };

  const fetchPublicEvents = useCallback(async () => {
    try {
      const res = await fetch('/api/public/events');
      if (!res.ok) return;
      const data = (await res.json()) as { events?: EventRecord[] };
      if (Array.isArray(data.events)) {
        setPublicEvents(data.events);
      }
    } catch {
      // Keep current events in memory if offline
    }
  }, []);

  useEffect(() => {
    if (activeView === 'public') {
      fetchPublicEvents();
    }
  }, [activeView, fetchPublicEvents]);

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
    setSheetMeta(null);
    setSelectedTabTitle('');
    setSheetPreviewRows([]);
    await logout().catch(() => null);
    setActiveView('public');
  };

  const handleSessionExpired = () => {
    setAdminToken(null);
    setAdminEmail('');
    showToast('error', 'Admin session expired. Please sign in again.');
  };

  const activeHeroEvent = selectActiveHeroEvent(publicEvents);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {activeView === 'public' ? (
        <main>
          <HeroSection
            events={publicEvents}
            onOpenCms={() => setActiveView('cms')}
          />
          <SpeakersAndSchedule />
          <RegistrationForm
            activeEvent={activeHeroEvent}
            onRegistrationComplete={() => {
              fetchPublicEvents();
              showToast('success', 'Registration published successfully!');
            }}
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
          sheetInput={sheetInput}
          onSheetInputChange={setSheetInput}
          sheetMeta={sheetMeta}
          onSheetMetaChange={setSheetMeta}
          selectedTabTitle={selectedTabTitle}
          onSelectedTabTitleChange={setSelectedTabTitle}
          sheetPreviewRows={sheetPreviewRows}
          onSheetPreviewRowsChange={setSheetPreviewRows}
          onBackToPublic={() => setActiveView('public')}
          onLockCms={handleLockCms}
          onSessionExpired={handleSessionExpired}
          onEventsChange={setPublicEvents}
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
