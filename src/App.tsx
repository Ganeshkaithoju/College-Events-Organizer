import { useCallback, useEffect, useState } from 'react';
import AdminAuthGate from './components/AdminAuthGate';
import AvailableEventsSection from './components/AvailableEventsSection';
import EventCmsPortal from './components/EventCmsPortal';
import HeroSection from './components/HeroSection';
import RegistrationForm from './components/RegistrationForm';
import SpeakersAndSchedule from './components/SpeakersAndSchedule';
import ConfirmationToastContainer from './components/ToastBanner';
import {
  INITIAL_EVENTS,
  selectActiveHeroEvent,
  sortActiveEventsBySoonestExpiry,
} from './data/eventContent';
import {
  fetchPublicEventsFromFirestore,
  testFirestoreConnection,
} from './lib/firestoreDb';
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
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [selectionNonce, setSelectionNonce] = useState(0);

  // Keep connected Google Sheet metadata alive across CMS <-> Registration Site switches
  const [sheetInput, setSheetInput] = useState('');
  const [sheetMeta, setSheetMeta] = useState<SpreadsheetMetadata | null>(null);
  const [selectedTabTitle, setSelectedTabTitle] = useState('');
  const [sheetPreviewRows, setSheetPreviewRows] = useState<string[][]>([]);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3000);
  }, []);

  useEffect(() => {
    testFirestoreConnection().catch(() => null);
  }, []);

  const fetchPublicEvents = useCallback(async () => {
    try {
      const { events: firestoreEvents, seeded } =
        await fetchPublicEventsFromFirestore();
      if (seeded) {
        setPublicEvents(firestoreEvents);
        return;
      }

      const res = await fetch('/api/public/events');
      if (res.ok) {
        const data = (await res.json()) as { events?: EventRecord[] };
        if (Array.isArray(data.events) && data.events.length > 0) {
          setPublicEvents(data.events);
          return;
        }
      }
      setPublicEvents(firestoreEvents);
    } catch {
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
    }
  }, []);

  useEffect(() => {
    if (activeView === 'public') {
      fetchPublicEvents();
    }
  }, [activeView, fetchPublicEvents]);

  // Refresh public events when browser tab regains focus so deletions/edits reflect immediately
  useEffect(() => {
    if (activeView !== 'public') return;
    const handleFocus = () => {
      fetchPublicEvents();
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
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

  const activeEvents = sortActiveEventsBySoonestExpiry(publicEvents);
  const activeHeroEvent = selectActiveHeroEvent(publicEvents);
  const targetRegistrationEvent =
    activeEvents.find((evt) => evt.id === selectedEventId) ?? activeHeroEvent;

  const handleSelectEventForRegistration = (evt: EventRecord) => {
    setSelectedEventId(evt.id);
    setSelectionNonce((prev) => prev + 1);
    window.setTimeout(() => {
      document
        .getElementById('registration-section')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {activeView === 'public' ? (
        <main>
          <HeroSection
            events={publicEvents}
            onOpenCms={() => setActiveView('cms')}
            onRegisterEvent={handleSelectEventForRegistration}
          />
          <AvailableEventsSection
            events={publicEvents}
            selectedEventId={targetRegistrationEvent?.id}
            onRegisterEvent={handleSelectEventForRegistration}
          />
          <SpeakersAndSchedule activeEvent={targetRegistrationEvent} />
          <RegistrationForm
            activeEvent={targetRegistrationEvent}
            selectionNonce={selectionNonce}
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
          onBackToPublic={() => {
            fetchPublicEvents();
            setActiveView('public');
          }}
          onLockCms={handleLockCms}
          onSessionExpired={handleSessionExpired}
          onEventsChange={setPublicEvents}
          onToast={showToast}
        />
      )}

      <ConfirmationToastContainer
        toasts={toasts}
        onDismiss={(id) =>
          setToasts((prev) => prev.filter((item) => item.id !== id))
        }
      />
    </div>
  );
}
