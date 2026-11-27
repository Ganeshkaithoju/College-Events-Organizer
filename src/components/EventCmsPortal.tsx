import { useCallback, useEffect, useRef, useState, FormEvent } from 'react';
import { User } from 'firebase/auth';
import {
  Activity,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Lock,
  Mail,
  Mic,
  Pencil,
  PlusCircle,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Table2,
  Trash2,
  UserPlus,
  Users,
  Webhook,
  Workflow,
  XCircle,
} from 'lucide-react';
import {
  INITIAL_EVENTS,
  INITIAL_REGISTRATIONS,
  N8N_WORKFLOW_NODES,
  formatEventDateRange,
  isEventExpired,
  selectActiveHeroEvent,
} from '../data/eventContent';
import {
  createEventInFirestore,
  deleteAdminFromFirestore,
  deleteEventInFirestore,
  expireEventInFirestore,
  fetchPublicEventsFromFirestore,
  saveAdminToFirestore,
  subscribeAdminFirestoreData,
  submitRegistrationToFirestore,
  testFirestoreConnection,
  updateEventInFirestore,
  updateRegistrationStatusInFirestore,
} from '../lib/firestoreDb';
import {
  appendRegistrationRows,
  createRegistrationSpreadsheet,
  getSpreadsheetMetadata,
  readSheetRows,
  sendConfirmationEmailViaGmail,
  SpreadsheetMetadata,
} from '../lib/googleWorkspaceApi';
import {
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
  subscribeFirebaseAuthUser,
} from '../lib/workspaceAuth';
import {
  AdminUser,
  EventRecord,
  RegistrationPayload,
  ServiceCredentials,
  Speaker,
  StoredRegistration,
  WorkflowNodeSpec,
} from '../types/event';
import CmsSpeakerEditor from './CmsSpeakerEditor';
import GoogleSignInButton from './GoogleSignInButton';
import WorkspaceConfirmModal, { WorkspaceConfirmAction } from './WorkspaceConfirmModal';

interface EventCmsPortalProps {
  adminToken: string;
  adminEmail: string;
  sheetInput: string;
  onSheetInputChange: (val: string) => void;
  sheetMeta: SpreadsheetMetadata | null;
  onSheetMetaChange: (meta: SpreadsheetMetadata | null) => void;
  selectedTabTitle: string;
  onSelectedTabTitleChange: (tab: string) => void;
  sheetPreviewRows: string[][];
  onSheetPreviewRowsChange: (rows: string[][]) => void;
  onBackToPublic: () => void;
  onLockCms: () => void;
  onSessionExpired: () => void;
  onEventsChange?: (events: EventRecord[]) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}

type CmsSection =
  | 'dashboard'
  | 'events'
  | 'speakers'
  | 'create'
  | 'credentials'
  | 'webhook'
  | 'registrations'
  | 'admins';

type CredentialTab = 'workspace' | 'n8n' | 'smtp' | 'sheets' | 'slack';

const WEBHOOK_PRESETS: Record<'full' | 'minimal' | 'invalid', string> = {
  full: JSON.stringify(
    {
      eventId: 'evt-ai-sprint-2026',
      eventName: 'Winter AI Builders Sprint',
      name: 'Priya Sharma',
      email: 'priya.sharma@techcollege.edu',
      phone: '+91 98111 22334',
      college: 'Indian Institute of Technology Delhi',
      year: '3rd',
      department: 'Computer Science',
      events: ['Hackathon', 'AI/ML Workshop'],
      tshirt: 'M',
      dietary: 'Vegetarian',
      requirements: 'Need power socket access for GPU laptop.',
      referral: 'DEVCLUB25',
      timestamp: new Date().toISOString(),
    },
    null,
    2
  ),
  minimal: JSON.stringify(
    {
      eventId: 'evt-ai-sprint-2026',
      eventName: 'Winter AI Builders Sprint',
      name: 'Vikram Menon',
      email: 'vikram.menon@campus.ac.in',
      phone: '9845012345',
      college: 'RV College of Engineering',
      year: '2nd',
      department: 'Electronics',
      events: ['Robotics Expo'],
      tshirt: 'L',
      dietary: 'None',
      requirements: '',
      referral: '',
      timestamp: new Date().toISOString(),
    },
    null,
    2
  ),
  invalid: JSON.stringify(
    {
      name: 'A',
      email: 'not-an-email',
      phone: '123',
      college: '',
      events: [],
      tshirt: 'XXXL',
    },
    null,
    2
  ),
};

export default function EventCmsPortal({
  adminToken,
  adminEmail,
  sheetInput,
  onSheetInputChange,
  sheetMeta,
  onSheetMetaChange,
  selectedTabTitle,
  onSelectedTabTitleChange,
  sheetPreviewRows,
  onSheetPreviewRowsChange,
  onBackToPublic,
  onLockCms,
  onSessionExpired,
  onEventsChange,
  onToast,
}: EventCmsPortalProps) {
  const [events, setEvents] = useState<EventRecord[]>(INITIAL_EVENTS);
  const [registrations, setRegistrations] =
    useState<StoredRegistration[]>(INITIAL_REGISTRATIONS);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [confirmDeleteEventId, setConfirmDeleteEventId] = useState<string | null>(null);
  const [isDeletingEvent, setIsDeletingEvent] = useState(false);

  const [activeSection, setActiveSection] = useState<CmsSection>('dashboard');
  const [selectedNode, setSelectedNode] = useState<WorkflowNodeSpec>(N8N_WORKFLOW_NODES[0]);

  // Firebase Auth User (Cloud Firestore persistence) vs Google Workspace OAuth Access Token (Sheets/Gmail)
  const [firebaseAuthUser, setFirebaseAuthUser] = useState<User | null>(null);
  const [workspaceUser, setWorkspaceUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Connected Spreadsheet Loading & Live Diagnostics State
  const [isLoadingSheet, setIsLoadingSheet] = useState(false);
  const [isRunningDiagnostics, setIsRunningDiagnostics] = useState(false);
  const [diagnosticResults, setDiagnosticResults] = useState<
    Array<{ label: string; ok: boolean; detail: string }>
  >([]);

  // Explicit Confirmation Modal for Workspace Mutations
  const [confirmAction, setConfirmAction] = useState<WorkspaceConfirmAction | null>(null);
  const [isExecutingAction, setIsExecutingAction] = useState(false);

  // Create Event Form State
  const [evtName, setEvtName] = useState('');
  const [evtTagline, setEvtTagline] = useState('Innovate · Connect · Inspire');
  const [evtVenue, setEvtVenue] = useState('Main Auditorium, Block A');
  const [evtStart, setEvtStart] = useState('2026-12-01');
  const [evtEnd, setEvtEnd] = useState('2026-12-03');
  const [evtRegOpen, setEvtRegOpen] = useState('2026-11-01');
  const [evtRegClose, setEvtRegClose] = useState('2026-11-29');
  const [evtMaxAttendees, setEvtMaxAttendees] = useState('300');
  const [evtUrl, setEvtUrl] = useState(
    'https://college-events-organizer.vercel.app/#registration-section'
  );
  const [evtWebhook, setEvtWebhook] = useState(
    'https://college-events-organizer.vercel.app/api/webhook/event-register'
  );
  const [evtAutoExpire, setEvtAutoExpire] = useState(true);
  const [evtSpeakers, setEvtSpeakers] = useState<Speaker[]>([]);
  const [isCreatingEvent, setIsCreatingEvent] = useState(false);

  // Edit Event & Speakers Form State
  const [editingEventId, setEditingEventId] = useState<string>('');
  const [editName, setEditName] = useState('');
  const [editTagline, setEditTagline] = useState('');
  const [editVenue, setEditVenue] = useState('');
  const [editStart, setEditStart] = useState('');
  const [editEnd, setEditEnd] = useState('');
  const [editRegOpen, setEditRegOpen] = useState('');
  const [editRegClose, setEditRegClose] = useState('');
  const [editMaxAttendees, setEditMaxAttendees] = useState('250');
  const [editUrl, setEditUrl] = useState('');
  const [editWebhook, setEditWebhook] = useState('');
  const [editAutoExpire, setEditAutoExpire] = useState(true);
  const [editSpeakers, setEditSpeakers] = useState<Speaker[]>([]);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Credentials State
  const [credTab, setCredTab] = useState<CredentialTab>('workspace');
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});
  const [credentials, setCredentials] = useState<ServiceCredentials>({
    n8n: {
      apiKey: '',
      instanceUrl: 'https://college-events-organizer.vercel.app',
      webhookPath: '/api/webhook/event-register',
    },
    smtp: {
      host: 'smtp.gmail.com',
      port: '587',
      username: '',
      password: '',
      fromEmail: 'events@college-events-organizer.vercel.app',
    },
    sheets: {
      serviceAccountEmail: '',
      privateKey: '',
      spreadsheetId: '',
    },
    slack: {
      botToken: '',
      channelId: '#techfest-registrations',
    },
  });
  const [credTestStatus, setCredTestStatus] = useState<
    Record<string, { ok: boolean; text: string }>
  >({});
  const [isTestingCred, setIsTestingCred] = useState(false);
  const [isSavingCred, setIsSavingCred] = useState(false);

  // Webhook Monitor State
  const [webhookPayload, setWebhookPayload] = useState<string>(WEBHOOK_PRESETS.full);
  const [webhookResponse, setWebhookResponse] = useState<{
    status: number;
    body: unknown;
  } | null>(null);
  const [isFiringWebhook, setIsFiringWebhook] = useState(false);

  // Admin Users Management State
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [primaryApiAdmins, setPrimaryApiAdmins] = useState<AdminUser[]>([]);
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminAuthType, setNewAdminAuthType] = useState<'google' | 'passcode'>('google');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [isSavingAdmin, setIsSavingAdmin] = useState(false);

  const onEventsChangeRef = useRef(onEventsChange);
  onEventsChangeRef.current = onEventsChange;
  const primaryApiAdminsRef = useRef(primaryApiAdmins);
  primaryApiAdminsRef.current = primaryApiAdmins;
  const autoEmailedIdsRef = useRef<Set<string>>(new Set());
  const autoSyncedIdsRef = useRef<Set<string>>(new Set());
  const isAutoProcessingRef = useRef(false);

  const populateEditForm = useCallback((evt: EventRecord) => {
    setEditingEventId(evt.id);
    setEditName(evt.name);
    setEditTagline(evt.tagline || 'Innovate · Connect · Inspire');
    setEditVenue(evt.venue || 'Main Auditorium, Block A');
    setEditStart(evt.startDate);
    setEditEnd(evt.endDate);
    setEditRegOpen(evt.regOpenDate);
    setEditRegClose(evt.regCloseDate);
    setEditMaxAttendees(String(evt.maxAttendees));
    setEditUrl(evt.registrationUrl);
    setEditWebhook(
      evt.webhookUrl || 'https://college-events-organizer.vercel.app/api/webhook/event-register'
    );
    setEditAutoExpire(Boolean(evt.autoExpire));
    setEditSpeakers(Array.isArray(evt.speakers) ? evt.speakers : []);
  }, []);

  // Fetch fallback/API records & primary admin list
  const loadAdminData = useCallback(async () => {
    setIsLoadingData(true);
    try {
      const headers = { Authorization: `Bearer ${adminToken}` };
      const [evtRes, regRes, admRes, credRes, fsPublic] = await Promise.all([
        fetch('/api/events', { headers }),
        fetch('/api/registrations', { headers }),
        fetch('/api/admin/users', { headers }),
        fetch('/api/admin/credentials', { headers }).catch(() => null),
        fetchPublicEventsFromFirestore().catch(() => null),
      ]);

      if (evtRes.status === 401 || regRes.status === 401 || admRes.status === 401) {
        onSessionExpired();
        return;
      }

      if (credRes && credRes.ok) {
        const credJson = (await credRes.json().catch(() => null)) as {
          n8n?: { instanceUrl?: string; webhookPath?: string };
          slack?: { channelId?: string };
          sheets?: { serviceAccountEmail?: string; spreadsheetId?: string };
        } | null;
        if (credJson) {
          setCredentials((prev) => ({
            ...prev,
            n8n: {
              ...prev.n8n,
              instanceUrl: credJson.n8n?.instanceUrl || prev.n8n.instanceUrl,
              webhookPath: credJson.n8n?.webhookPath || prev.n8n.webhookPath,
            },
            slack: {
              ...prev.slack,
              channelId: credJson.slack?.channelId || prev.slack.channelId,
            },
            sheets: {
              ...prev.sheets,
              serviceAccountEmail:
                credJson.sheets?.serviceAccountEmail || prev.sheets.serviceAccountEmail,
              spreadsheetId: credJson.sheets?.spreadsheetId || prev.sheets.spreadsheetId,
            },
          }));
        }
      }

      if (!firebaseAuthUser) {
        if (fsPublic && fsPublic.seeded) {
          setEvents(fsPublic.events);
          onEventsChangeRef.current?.(fsPublic.events);
        } else if (evtRes.ok) {
          const evtJson = await evtRes.json();
          if (evtJson?.events) {
            setEvents(evtJson.events);
            onEventsChangeRef.current?.(evtJson.events);
          }
        }
        if (regRes.ok) {
          const regJson = await regRes.json();
          if (regJson?.registrations) setRegistrations(regJson.registrations);
        }
      }

      if (admRes.ok) {
        const admJson = (await admRes.json()) as { admins?: AdminUser[] };
        if (admJson?.admins) {
          const primaries = admJson.admins.filter((a) => a.isPrimary);
          setPrimaryApiAdmins(primaries);
          if (!firebaseAuthUser) {
            setAdmins(admJson.admins);
          }
        }
      }
    } catch {
      onToast('error', 'Failed to load CMS data');
    } finally {
      setIsLoadingData(false);
    }
  }, [adminToken, firebaseAuthUser, onSessionExpired, onToast]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  // Listen for Firebase Auth user and Workspace OAuth token
  useEffect(() => {
    const unsubFirebase = subscribeFirebaseAuthUser((user) => {
      setFirebaseAuthUser(user);
    });
    const unsubWorkspace = initAuth(
      (user, token) => {
        setWorkspaceUser(user);
        setNeedsAuth(!token);
      },
      () => {
        setWorkspaceUser(null);
        setNeedsAuth(true);
      }
    );
    return () => {
      unsubFirebase();
      unsubWorkspace();
    };
  }, []);

  // Real-time Firestore subscriptions whenever an authorized Google admin is signed in
  useEffect(() => {
    if (!firebaseAuthUser) return;
    const unsub = subscribeAdminFirestoreData({
      onEvents: (fsEvents) => {
        setEvents(fsEvents);
        onEventsChangeRef.current?.(fsEvents);
        setIsLoadingData(false);
      },
      onRegistrations: (fsRegs) => {
        setRegistrations(fsRegs);
      },
      onAdmins: (fsAdmins) => {
        setAdmins((prev) => {
          const basePrimaries =
            primaryApiAdminsRef.current.length > 0
              ? primaryApiAdminsRef.current
              : prev.filter((a) => a.isPrimary);
          const merged = [...basePrimaries];
          for (const fa of fsAdmins) {
            if (!merged.some((m) => m.email.toLowerCase() === fa.email.toLowerCase())) {
              merged.push(fa);
            }
          }
          return merged;
        });
      },
      onError: () => {
        setIsLoadingData(false);
      },
    });
    return () => unsub();
  }, [firebaseAuthUser]);

  // Automatically send confirmation Gmail and append to attached Google Sheet
  // for newly received registrations whenever Google Workspace is connected.
  useEffect(() => {
    if (needsAuth || isAutoProcessingRef.current || registrations.length === 0) return;

    let cancelled = false;
    const runAutoSync = async () => {
      const token = await getAccessToken().catch(() => null);
      if (!token || cancelled) return;

      const pendingEmails = registrations.filter(
        (r) => !r.emailSent && r.id !== 'reg-1002' && !autoEmailedIdsRef.current.has(r.id)
      );
      const pendingSheets =
        sheetMeta && selectedTabTitle
          ? registrations.filter(
              (r) => !r.sheetSynced && r.id !== 'reg-1002' && !autoSyncedIdsRef.current.has(r.id)
            )
          : [];

      if (pendingEmails.length === 0 && pendingSheets.length === 0) return;

      isAutoProcessingRef.current = true;
      try {
        for (const reg of pendingEmails) {
          if (cancelled) break;
          autoEmailedIdsRef.current.add(reg.id);
          const matchedEvt = events.find(
            (e) =>
              e.id === reg.eventId ||
              (reg.eventName && e.name.toLowerCase() === reg.eventName.toLowerCase())
          );
          const eventDetails = {
            name: matchedEvt?.name || reg.eventName || 'College Summit Event',
            dateRange: matchedEvt
              ? formatEventDateRange(matchedEvt.startDate, matchedEvt.endDate)
              : 'Upcoming Schedule',
            venue: matchedEvt?.venue || 'Main Auditorium, Block A',
          };
          try {
            await sendConfirmationEmailViaGmail(token, reg, eventDetails);
            setRegistrations((prev) =>
              prev.map((item) => (item.id === reg.id ? { ...item, emailSent: true } : item))
            );
            if (firebaseAuthUser) {
              await updateRegistrationStatusInFirestore(reg.id, { emailSent: true }).catch(
                () => null
              );
            }
            await fetch(`/api/registrations/${encodeURIComponent(reg.id)}`, {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${adminToken}`,
              },
              body: JSON.stringify({ emailSent: true }),
            }).catch(() => null);
            onToast('success', `Auto-sent confirmation email to ${reg.email}`);
          } catch {
            // Leave emailSent false so admin can retry manually if needed
          }
        }

        if (pendingSheets.length > 0 && sheetMeta && selectedTabTitle && !cancelled) {
          for (const reg of pendingSheets) {
            autoSyncedIdsRef.current.add(reg.id);
          }
          try {
            await appendRegistrationRows(
              token,
              sheetMeta.spreadsheetId,
              selectedTabTitle,
              pendingSheets
            );
            const syncedIds = new Set(pendingSheets.map((r) => r.id));
            setRegistrations((prev) =>
              prev.map((item) =>
                syncedIds.has(item.id) ? { ...item, sheetSynced: true } : item
              )
            );
            for (const reg of pendingSheets) {
              if (firebaseAuthUser) {
                await updateRegistrationStatusInFirestore(reg.id, { sheetSynced: true }).catch(
                  () => null
                );
              }
              await fetch(`/api/registrations/${encodeURIComponent(reg.id)}`, {
                method: 'PATCH',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({ sheetSynced: true }),
              }).catch(() => null);
            }
            const rows = await readSheetRows(token, sheetMeta.spreadsheetId, selectedTabTitle);
            onSheetPreviewRowsChange(rows);
            onToast(
              'success',
              `Auto-logged ${pendingSheets.length} registration(s) to "${sheetMeta.title}"`
            );
          } catch {
            // Leave sheetSynced false so admin can retry manually if needed
          }
        }
      } finally {
        isAutoProcessingRef.current = false;
      }
    };

    runAutoSync();
    return () => {
      cancelled = true;
    };
  }, [
    registrations,
    needsAuth,
    sheetMeta,
    selectedTabTitle,
    events,
    firebaseAuthUser,
    adminToken,
    onSheetPreviewRowsChange,
    onToast,
  ]);

  // Keep event editor synchronized when switching to Speakers & Edit tab
  useEffect(() => {
    if (activeSection !== 'speakers') return;
    const target =
      events.find((e) => e.id === editingEventId) ||
      selectActiveHeroEvent(events) ||
      events[0];
    if (target && target.id !== editingEventId) {
      populateEditForm(target);
    }
  }, [activeSection, events, editingEventId, populateEditForm]);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    try {
      const result = await googleSignIn();
      setWorkspaceUser(result.user);
      setNeedsAuth(false);
      onToast('success', `Connected Google Workspace as ${result.user.email}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed';
      onToast('error', msg);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await logout();
    setWorkspaceUser(null);
    setNeedsAuth(true);
    onSheetMetaChange(null);
    onSheetPreviewRowsChange([]);
    onToast('success', 'Disconnected Google Workspace session.');
  };

  const ensureWorkspaceToken = async (): Promise<string | null> => {
    const token = await getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      onToast('error', 'Please sign in with Google in Credentials first.');
      setActiveSection('credentials');
      setCredTab('workspace');
      return null;
    }
    return token;
  };

  const handleLoadSpreadsheet = async () => {
    if (!sheetInput.trim()) {
      onToast('error', 'Enter a Google Spreadsheet URL or ID.');
      return;
    }
    const token = await ensureWorkspaceToken();
    if (!token) return;

    setIsLoadingSheet(true);
    try {
      const meta = await getSpreadsheetMetadata(token, sheetInput);
      onSheetMetaChange(meta);
      const firstTab = meta.sheets[0]?.title || '';
      onSelectedTabTitleChange(firstTab);
      if (firstTab) {
        const rows = await readSheetRows(token, meta.spreadsheetId, firstTab);
        onSheetPreviewRowsChange(rows);
      }
      onToast('success', `Loaded spreadsheet "${meta.title}"`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load spreadsheet';
      onToast('error', msg);
    } finally {
      setIsLoadingSheet(false);
    }
  };

  const handleTabChange = async (tabTitle: string) => {
    onSelectedTabTitleChange(tabTitle);
    if (!sheetMeta) return;
    const token = await ensureWorkspaceToken();
    if (!token) return;
    setIsLoadingSheet(true);
    try {
      const rows = await readSheetRows(token, sheetMeta.spreadsheetId, tabTitle);
      onSheetPreviewRowsChange(rows);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to read tab';
      onToast('error', msg);
    } finally {
      setIsLoadingSheet(false);
    }
  };

  const requestCreateSpreadsheet = async () => {
    const token = await ensureWorkspaceToken();
    if (!token) return;

    const activeEvt = selectActiveHeroEvent(events);
    const sheetTitle = activeEvt
      ? `${activeEvt.name} Registrations`
      : 'College Event Registrations';

    setConfirmAction({
      title: 'Create New Google Spreadsheet?',
      description: `This will create a new Google Sheet titled "${sheetTitle}" in your Google Drive with registration header columns (including Event Name).`,
      confirmLabel: 'Create Spreadsheet',
      onConfirm: async () => {
        const meta = await createRegistrationSpreadsheet(token, sheetTitle);
        onSheetMetaChange(meta);
        onSheetInputChange(meta.spreadsheetId);
        const firstTab = meta.sheets[0]?.title || 'Registrations';
        onSelectedTabTitleChange(firstTab);
        const rows = await readSheetRows(token, meta.spreadsheetId, firstTab);
        onSheetPreviewRowsChange(rows);
        onToast('success', `Created Google Sheet "${meta.title}"`);
      },
    });
  };

  const runConnectionDiagnostics = async () => {
    setIsRunningDiagnostics(true);
    const checks: Array<{ label: string; ok: boolean; detail: string }> = [];

    const dbOk = await testFirestoreConnection();
    checks.push({
      label: 'Cloud Firestore Real-Time Database',
      ok: dbOk,
      detail: dbOk
        ? firebaseAuthUser
          ? `Connected & authenticated as ${firebaseAuthUser.email} (real-time writes active)`
          : 'Database reachable — sign in with Google above to unlock persistent CMS writes'
        : 'Unable to verify Firestore connection',
    });

    try {
      const pubRes = await fetch('/api/public/events');
      checks.push({
        label: 'Public Events API (/api/public/events)',
        ok: pubRes.ok,
        detail: pubRes.ok ? `Healthy (HTTP ${pubRes.status})` : `Failed (HTTP ${pubRes.status})`,
      });
    } catch {
      checks.push({
        label: 'Public Events API (/api/public/events)',
        ok: false,
        detail: 'Network error reaching endpoint',
      });
    }

    try {
      const webhookRes = await fetch('/api/webhook/event-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ _probe: true }),
      });
      const webhookJson = await webhookRes.json().catch(() => null);
      const ok = webhookRes.ok && webhookJson?.status === 'ok';
      checks.push({
        label: 'Registration Webhook (/api/webhook/event-register)',
        ok,
        detail: ok
          ? 'Listening & ready'
          : `Unexpected response (HTTP ${webhookRes.status})`,
      });
    } catch {
      checks.push({
        label: 'Registration Webhook (/api/webhook/event-register)',
        ok: false,
        detail: 'Network error probing webhook',
      });
    }

    const token = await getAccessToken();
    checks.push({
      label: 'Google Workspace OAuth (Sheets + Gmail)',
      ok: Boolean(token),
      detail: token
        ? `Authenticated as ${workspaceUser?.email || 'Google user'}`
        : 'Not connected — click "Sign in with Google" above to attach Sheets & send Gmail',
    });

    if (token && sheetMeta) {
      try {
        const meta = await getSpreadsheetMetadata(token, sheetMeta.spreadsheetId);
        checks.push({
          label: 'Attached Google Spreadsheet',
          ok: true,
          detail: `Verified read access to "${meta.title}" (tab: ${selectedTabTitle || meta.sheets[0]?.title || 'Sheet1'})`,
        });
      } catch (err: unknown) {
        checks.push({
          label: 'Attached Google Spreadsheet',
          ok: false,
          detail: err instanceof Error ? err.message : 'Unable to read spreadsheet',
        });
      }
    } else {
      checks.push({
        label: 'Attached Google Spreadsheet',
        ok: false,
        detail: 'No Google Sheet attached yet — paste a Sheet URL/ID or click "Create New Sheet".',
      });
    }

    setDiagnosticResults(checks);
    setIsRunningDiagnostics(false);
  };

  const handleTestCredentialConnection = async () => {
    setIsTestingCred(true);
    try {
      const payloadConfig =
        credTab === 'n8n'
          ? credentials.n8n
          : credTab === 'smtp'
          ? credentials.smtp
          : credTab === 'sheets'
          ? credentials.sheets
          : credentials.slack;

      const res = await fetch('/api/admin/verify-connection', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ type: credTab, config: payloadConfig }),
      });

      if (res.status === 401) {
        onSessionExpired();
        return;
      }

      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok) {
        const errMsg = json?.error || `Verification failed (HTTP ${res.status})`;
        setCredTestStatus((p) => ({
          ...p,
          [credTab]: { ok: false, text: errMsg },
        }));
        onToast('error', errMsg);
        return;
      }

      const okMsg = json.message || 'Connection verified.';
      setCredTestStatus((p) => ({
        ...p,
        [credTab]: { ok: true, text: okMsg },
      }));
      onToast('success', `${credTab.toUpperCase()} connection verified`);
    } catch {
      const errMsg = 'Network error running connection test.';
      setCredTestStatus((p) => ({
        ...p,
        [credTab]: { ok: false, text: errMsg },
      }));
      onToast('error', errMsg);
    } finally {
      setIsTestingCred(false);
    }
  };

  const requestSyncToSheets = async (targets: StoredRegistration[]) => {
    if (targets.length === 0) return;
    const token = await ensureWorkspaceToken();
    if (!token) return;
    if (!sheetMeta || !selectedTabTitle) {
      onToast('error', 'Connect or create a Google Sheet in Credentials first.');
      setActiveSection('credentials');
      setCredTab('workspace');
      return;
    }

    setConfirmAction({
      title: 'Append Registrations to Google Sheets?',
      description: `You are about to append ${targets.length} registration row(s) to "${sheetMeta.title}" (tab: "${selectedTabTitle}"). Each row includes the Event Name.`,
      items: targets.map(
        (r) => `[${r.eventName || 'Event'}] ${r.name} (${r.email}) — ${r.events.join(', ')}`
      ),
      confirmLabel: `Append ${targets.length} Row${targets.length > 1 ? 's' : ''}`,
      onConfirm: async () => {
        await appendRegistrationRows(token, sheetMeta.spreadsheetId, selectedTabTitle, targets);
        for (const reg of targets) {
          const updated: StoredRegistration = { ...reg, sheetSynced: true };
          setRegistrations((prev) =>
            prev.map((item) => (item.id === updated.id ? updated : item))
          );
          if (firebaseAuthUser) {
            await updateRegistrationStatusInFirestore(reg.id, { sheetSynced: true }).catch(
              () => null
            );
          }
          const patchRes = await fetch(`/api/registrations/${encodeURIComponent(reg.id)}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${adminToken}`,
            },
            body: JSON.stringify({ sheetSynced: true }),
          });
          if (patchRes.status === 401) {
            onSessionExpired();
            return;
          }
        }
        const rows = await readSheetRows(token, sheetMeta.spreadsheetId, selectedTabTitle);
        onSheetPreviewRowsChange(rows);
        onToast('success', `Appended ${targets.length} row(s) to "${sheetMeta.title}"`);
      },
    });
  };

  const requestSendGmail = async (reg: StoredRegistration) => {
    const token = await ensureWorkspaceToken();
    if (!token) return;

    const matchedEvt = events.find(
      (e) =>
        e.id === reg.eventId ||
        (reg.eventName && e.name.toLowerCase() === reg.eventName.toLowerCase())
    );
    const resolvedEventName = matchedEvt?.name || reg.eventName || 'College Summit Event';
    const eventDetails = {
      name: resolvedEventName,
      dateRange: matchedEvt
        ? formatEventDateRange(matchedEvt.startDate, matchedEvt.endDate)
        : 'Upcoming Schedule',
      venue: matchedEvt?.venue || 'Main Auditorium, Block A',
    };
    const emailSubject = `Confirmation: ${eventDetails.name}`;

    setConfirmAction({
      title: 'Send Confirmation Email via Gmail?',
      description: `This will send an official confirmation email from your connected Gmail account (${workspaceUser?.email || 'me'}) to ${reg.email}.`,
      items: [
        `Enrolled Event: ${eventDetails.name}`,
        `Recipient: ${reg.name} <${reg.email}>`,
        `Subject: ${emailSubject}`,
        `Tracks: ${reg.events.join(', ')}`,
      ],
      confirmLabel: 'Send Email',
      onConfirm: async () => {
        await sendConfirmationEmailViaGmail(token, reg, eventDetails);
        const updated: StoredRegistration = { ...reg, emailSent: true };
        setRegistrations((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
        if (firebaseAuthUser) {
          await updateRegistrationStatusInFirestore(reg.id, { emailSent: true }).catch(
            () => null
          );
        }
        const patchRes = await fetch(`/api/registrations/${encodeURIComponent(reg.id)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ emailSent: true }),
        });
        if (patchRes.status === 401) {
          onSessionExpired();
          return;
        }
        onToast('success', `Confirmation email sent to ${reg.email}`);
      },
    });
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    setIsExecutingAction(true);
    try {
      await confirmAction.onConfirm();
      setConfirmAction(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Workspace operation failed';
      onToast('error', msg);
    } finally {
      setIsExecutingAction(false);
    }
  };

  const requireFirebaseWriteAccess = (): boolean => {
    if (firebaseAuthUser) return true;
    onToast(
      'error',
      'Connect your authorized Google account above to permanently save or delete events in Cloud Firestore.'
    );
    return false;
  };

  const handleCreateEventSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!evtName.trim()) return;
    if (!requireFirebaseWriteAccess()) return;

    setIsCreatingEvent(true);
    try {
      const created = await createEventInFirestore({
        name: evtName.trim(),
        tagline: evtTagline.trim() || 'Innovate · Connect · Inspire',
        venue: evtVenue.trim() || 'Main Auditorium, Block A',
        startDate: evtStart,
        endDate: evtEnd,
        regOpenDate: evtRegOpen,
        regCloseDate: evtRegClose,
        maxAttendees: Number(evtMaxAttendees) || 250,
        registrationUrl: evtUrl.trim(),
        webhookUrl: evtWebhook.trim(),
        autoExpire: evtAutoExpire,
        speakers: evtSpeakers,
      });

      await fetch('/api/events', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(created),
      }).catch(() => null);

      setEvents((prev) => {
        const next = prev.some((item) => item.id === created.id)
          ? prev
          : [created, ...prev];
        onEventsChange?.(next);
        return next;
      });
      setEvtName('');
      setEvtTagline('Innovate · Connect · Inspire');
      setEvtVenue('Main Auditorium, Block A');
      setEvtSpeakers([]);
      setEditingEventId(created.id);
      setActiveSection('events');
      onToast('success', `Created & saved "${created.name}" to database`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to create event';
      onToast('error', msg);
    } finally {
      setIsCreatingEvent(false);
    }
  };

  const handleSaveEditedEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingEventId || !editName.trim()) return;
    if (!requireFirebaseWriteAccess()) return;

    setIsSavingEdit(true);
    try {
      const updates = {
        name: editName.trim(),
        tagline: editTagline.trim() || 'Innovate · Connect · Inspire',
        venue: editVenue.trim() || 'Main Auditorium, Block A',
        startDate: editStart,
        endDate: editEnd,
        regOpenDate: editRegOpen,
        regCloseDate: editRegClose,
        maxAttendees: Math.max(1, Number(editMaxAttendees) || 250),
        registrationUrl: editUrl.trim(),
        autoExpire: editAutoExpire,
        speakers: editSpeakers,
      };

      await updateEventInFirestore(editingEventId, updates, editWebhook.trim());

      await fetch(`/api/events/${encodeURIComponent(editingEventId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ ...updates, webhookUrl: editWebhook.trim() }),
      }).catch(() => null);

      setEvents((prev) => {
        const next = prev.map((evt) =>
          evt.id === editingEventId
            ? { ...evt, ...updates, webhookUrl: editWebhook.trim() }
            : evt
        );
        onEventsChange?.(next);
        return next;
      });
      onToast('success', `Saved "${updates.name}" and ${updates.speakers.length} speaker(s) in real time`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update event & speakers';
      onToast('error', msg);
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleManualExpire = async (eventId: string) => {
    if (!requireFirebaseWriteAccess()) return;
    try {
      await expireEventInFirestore(eventId);
      await fetch(`/api/events/${encodeURIComponent(eventId)}/expire`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${adminToken}`,
        },
      }).catch(() => null);

      setEvents((prev) => {
        const next = prev.map((evt) =>
          evt.id === eventId ? { ...evt, manuallyExpired: true } : evt
        );
        onEventsChange?.(next);
        return next;
      });
      onToast('success', 'Event marked as Expired in database');
    } catch {
      onToast('error', 'Failed to expire event');
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    if (!requireFirebaseWriteAccess()) {
      setConfirmDeleteEventId(null);
      return;
    }
    setIsDeletingEvent(true);
    try {
      await deleteEventInFirestore(eventId);
      await fetch(`/api/events/${encodeURIComponent(eventId)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${adminToken}`,
        },
      }).catch(() => null);

      setEvents((prev) => {
        const next = prev.filter((evt) => evt.id !== eventId);
        onEventsChange?.(next);
        return next;
      });
      if (editingEventId === eventId) {
        setEditingEventId('');
      }
      setConfirmDeleteEventId(null);
      onToast('success', 'Event permanently deleted from database');
    } catch {
      onToast('error', 'Failed to delete event from database');
    } finally {
      setIsDeletingEvent(false);
    }
  };

  const handleFireWebhook = async () => {
    setIsFiringWebhook(true);
    setWebhookResponse(null);
    try {
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(webhookPayload);
      } catch {
        setWebhookResponse({
          status: 400,
          body: { status: 'error', message: 'Invalid JSON syntax in payload editor' },
        });
        setIsFiringWebhook(false);
        return;
      }

      const res = await fetch('/api/webhook/event-register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ ...parsed, _source: 'webhook-monitor' }),
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const json = await res.json();
      setWebhookResponse({ status: res.status, body: json });

      if (res.status === 200) {
        if (firebaseAuthUser && typeof parsed.name === 'string') {
          const targetEvt =
            events.find(
              (e) =>
                e.id === parsed.eventId ||
                (typeof parsed.eventName === 'string' &&
                  e.name.toLowerCase() === parsed.eventName.toLowerCase())
            ) || events[0];
          if (targetEvt) {
            const payloadForDb: RegistrationPayload = {
              eventId: targetEvt.id,
              eventName:
                typeof parsed.eventName === 'string' && parsed.eventName.trim()
                  ? parsed.eventName.trim()
                  : targetEvt.name,
              name: String(parsed.name || ''),
              email: String(parsed.email || ''),
              phone: String(parsed.phone || ''),
              college: String(parsed.college || ''),
              year: String(parsed.year || ''),
              department: String(parsed.department || ''),
              events: Array.isArray(parsed.events)
                ? parsed.events.map((item) => String(item))
                : ['General Track'],
              tshirt: String(parsed.tshirt || 'M'),
              dietary: String(parsed.dietary || 'None'),
              requirements: String(parsed.requirements || ''),
              referral: String(parsed.referral || ''),
              timestamp:
                typeof parsed.timestamp === 'string' && parsed.timestamp
                  ? parsed.timestamp
                  : new Date().toISOString(),
            };
            await submitRegistrationToFirestore(
              payloadForDb,
              'webhook-monitor',
              json?.registrationId
            ).catch(() => null);
          }
        }
        await loadAdminData();
        onToast('success', 'Webhook returned HTTP 200 and logged registration');
      } else {
        onToast('error', `Webhook returned HTTP ${res.status}`);
      }
    } catch {
      setWebhookResponse({
        status: 500,
        body: { status: 'error', message: 'Network error calling webhook endpoint' },
      });
    } finally {
      setIsFiringWebhook(false);
    }
  };

  const handleAddAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setIsSavingAdmin(true);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: newAdminName.trim(),
          email: newAdminEmail.trim(),
          authType: newAdminAuthType,
          password: newAdminAuthType === 'passcode' ? newAdminPassword : '',
        }),
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Failed to add admin');
      }
      if (firebaseAuthUser && json.admin) {
        await saveAdminToFirestore(json.admin).catch(() => null);
      }
      setAdmins((prev) =>
        prev.some((a) => a.email === json.admin.email) ? prev : [...prev, json.admin]
      );
      setNewAdminName('');
      setNewAdminEmail('');
      setNewAdminPassword('');
      onToast('success', `Added ${json.admin.email} as CMS Admin`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to add admin';
      onToast('error', msg);
    } finally {
      setIsSavingAdmin(false);
    }
  };

  const handleRemoveAdmin = async (adminRecord: AdminUser) => {
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(adminRecord.id)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${adminToken}`,
        },
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const json = await res.json();
      if (!res.ok && res.status !== 404) {
        throw new Error(json.error || 'Failed to remove admin');
      }
      if (firebaseAuthUser) {
        await deleteAdminFromFirestore(adminRecord.email || adminRecord.id).catch(() => null);
      }
      setAdmins((prev) => prev.filter((a) => a.id !== adminRecord.id));
      onToast('success', `Removed admin access for ${adminRecord.email}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to remove admin';
      onToast('error', msg);
    }
  };

  const emailsSentCount = registrations.filter((r) => r.emailSent).length;
  const activeEventsCount = events.filter((e) => !isEventExpired(e)).length;

  const navItems: Array<{ id: CmsSection; label: string; Icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
    { id: 'events', label: 'All Events', Icon: Calendar },
    { id: 'speakers', label: 'Speakers & Edit', Icon: Mic },
    { id: 'create', label: 'Create Event', Icon: PlusCircle },
    { id: 'credentials', label: 'Credentials', Icon: KeyRound },
    { id: 'webhook', label: 'Webhook Monitor', Icon: Webhook },
    { id: 'registrations', label: 'Registrations', Icon: Users },
    { id: 'admins', label: 'Manage Admins', Icon: UserPlus },
  ];

  const getEventStatus = (
    evt: EventRecord
  ): { label: string; badgeClass: string; pct: number; expired: boolean } => {
    const pct = Math.min(100, Math.round((evt.registeredCount / evt.maxAttendees) * 100));
    if (isEventExpired(evt)) {
      return {
        label: 'Expired',
        badgeClass: 'bg-red-50 text-red-700 border-red-200',
        pct: evt.manuallyExpired ? 100 : pct,
        expired: true,
      };
    }
    if (pct >= 85) {
      return {
        label: 'Expiring Soon',
        badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
        pct,
        expired: false,
      };
    }
    return {
      label: 'Active',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      pct,
      expired: false,
    };
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Top CMS Utility Bar */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-8 py-4">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToPublic}
              aria-label="Back to Public Registration Site"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Registration Site</span>
            </button>
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                EventCMS — Credential &amp; Event Management Portal
              </h1>
              <p className="text-xs text-slate-500">
                Authenticated Admin: <span className="font-semibold text-slate-700">{adminEmail}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {needsAuth ? (
              <GoogleSignInButton
                onClick={handleGoogleLogin}
                disabled={isLoggingIn}
                label={isLoggingIn ? 'Signing in...' : 'Connect Google Workspace'}
              />
            ) : (
              <div className="flex items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5">
                <span className="text-xs font-semibold text-emerald-800">
                  Workspace: {workspaceUser?.email}
                </span>
                <button
                  type="button"
                  onClick={handleGoogleLogout}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline cursor-pointer"
                >
                  Disconnect
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onLockCms}
              aria-label="Lock CMS and Sign Out"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Lock CMS</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main CMS Layout */}
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Sidebar Nav */}
        <aside className="lg:col-span-3">
          <nav
            aria-label="EventCMS Sections"
            className="bg-white rounded-xl p-3 card-shadow border border-slate-100 flex lg:flex-col gap-1 overflow-x-auto"
          >
            {navItems.map(({ id, label, Icon }) => {
              const active = activeSection === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveSection(id)}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                  {(id === 'registrations' || id === 'admins') && (
                    <span
                      className={`ml-auto text-xs px-2 py-0.5 rounded-full tabular-nums ${
                        active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {id === 'registrations' ? registrations.length : admins.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Content Panel */}
        <main className="lg:col-span-9 space-y-6">
          {!firebaseAuthUser && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="text-sm font-bold text-amber-900">
                    Cloud Database Write Access Paused (Passcode Session)
                  </p>
                  <p className="text-xs text-amber-800 mt-0.5">
                    Sign in with your authorized Google account above to create, edit speakers, or permanently delete events in real-time Firestore.
                  </p>
                </div>
              </div>
              <GoogleSignInButton
                onClick={handleGoogleLogin}
                disabled={isLoggingIn}
                label={isLoggingIn ? 'Connecting...' : 'Connect Google Account'}
              />
            </div>
          )}

          {/* 1. DASHBOARD + N8N WORKFLOW DIAGRAM */}
          {activeSection === 'dashboard' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-white rounded-xl p-5 card-shadow border border-slate-100">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Total Events
                  </p>
                  <p className="mt-2 text-3xl font-bold text-slate-900 tabular-nums">
                    {events.length}
                  </p>
                  <p className="mt-1 text-xs text-emerald-600 font-medium">
                    {activeEventsCount} active now
                  </p>
                </div>
                <div className="bg-white rounded-xl p-5 card-shadow border border-slate-100">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Registrations
                  </p>
                  <p className="mt-2 text-3xl font-bold text-indigo-600 tabular-nums">
                    {registrations.length}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Live webhook + form queue</p>
                </div>
                <div className="bg-white rounded-xl p-5 card-shadow border border-slate-100">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Emails Sent
                  </p>
                  <p className="mt-2 text-3xl font-bold text-sky-600 tabular-nums">
                    {emailsSentCount}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Via Gmail Workspace</p>
                </div>
                <div className="bg-white rounded-xl p-5 card-shadow border border-slate-100">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    n8n Webhook Status
                  </p>
                  <p className="mt-2 text-lg font-bold text-emerald-600 flex items-center gap-2">
                    <Activity className="w-5 h-5" aria-hidden="true" />
                    <span>Listening</span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500 truncate" title="https://college-events-organizer.vercel.app/api/webhook/event-register">
                    college-events-organizer.vercel.app/api/webhook/event-register
                  </p>
                </div>
              </div>

              {/* Part 2: Interactive n8n Workflow Diagram */}
              <div className="bg-white rounded-xl p-6 card-shadow border border-slate-100">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-200">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                      <Workflow className="w-5 h-5 text-indigo-600" aria-hidden="true" />
                      <span>n8n Automation Workflow Diagram</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Click any node across the 5 lanes to inspect its n8n configuration.
                    </p>
                  </div>
                </div>

                {/* 5-Lane Visual Grid */}
                <div className="mt-6 grid grid-cols-1 md:grid-cols-5 gap-3">
                  {[1, 2, 3, 4, 5].map((laneNum) => {
                    const laneNodes = N8N_WORKFLOW_NODES.filter((n) => n.lane === laneNum);
                    return (
                      <div
                        key={laneNum}
                        className="bg-slate-50 rounded-lg p-3 border border-slate-200 flex flex-col gap-3"
                      >
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                          Lane {laneNum}
                        </div>
                        {laneNodes.map((node) => {
                          const isSelected = selectedNode.id === node.id;
                          const isError = node.status === 'error';
                          return (
                            <button
                              key={node.id}
                              type="button"
                              onClick={() => setSelectedNode(node)}
                              className={`text-left rounded-lg p-3 transition-all cursor-pointer border ${
                                isError
                                  ? 'border-dashed border-red-400 bg-red-50/70 hover:bg-red-50'
                                  : isSelected
                                  ? 'border-indigo-600 bg-indigo-50 ring-2 ring-indigo-600/20'
                                  : 'border-slate-200 bg-white hover:border-indigo-300'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span
                                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                    isError
                                      ? 'bg-red-100 text-red-700'
                                      : 'bg-indigo-100 text-indigo-700'
                                  }`}
                                >
                                  {node.step}
                                </span>
                                <span className="text-[10px] text-slate-400 truncate">
                                  {node.nodeType.replace('n8n-nodes-base.', '')}
                                </span>
                              </div>
                              <p className="mt-2 text-xs font-bold text-slate-900">
                                {node.title}
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-500 leading-snug">
                                {node.subtitle}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>

                {/* Selected Node Configuration Inspector */}
                <div className="mt-5 bg-slate-900 text-slate-100 rounded-lg p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-700">
                    <div>
                      <span className="text-xs font-semibold text-sky-400">
                        Node Configuration · {selectedNode.nodeType}
                      </span>
                      <h3 className="text-sm font-bold text-white mt-0.5">
                        {selectedNode.step}. {selectedNode.title}
                      </h3>
                    </div>
                  </div>
                  <dl className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {Object.entries(selectedNode.configSummary).map(([k, v]) => (
                      <div key={k} className="bg-slate-800/70 rounded p-2.5">
                        <dt className="text-slate-400 font-medium">{k}</dt>
                        <dd className="text-slate-100 font-mono mt-1 break-all">{v}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </div>
            </>
          )}

          {/* 2. ALL EVENTS */}
          {activeSection === 'events' && (
            <div className="bg-white rounded-xl p-6 card-shadow border border-slate-100">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">All Events</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Monitor capacity progress, auto-expiry settings, and manually expire events.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSection('create')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <PlusCircle className="w-4 h-4" aria-hidden="true" />
                  <span>New Event</span>
                </button>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      <th className="py-3 pr-3">Event</th>
                      <th className="py-3 px-3">Dates</th>
                      <th className="py-3 px-3">Capacity</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 pl-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {events.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-sm text-slate-500">
                          No events configured. Click &ldquo;New Event&rdquo; to create one.
                        </td>
                      </tr>
                    ) : (
                      events.map((evt) => {
                        const status = getEventStatus(evt);
                        const isConfirmingDelete = confirmDeleteEventId === evt.id;
                        return (
                          <tr key={evt.id}>
                            <td className="py-4 pr-3">
                              <p className="font-semibold text-slate-900">{evt.name}</p>
                              <p className="text-xs text-slate-500 mt-0.5">
                                {evt.venue || 'Main Auditorium, Block A'} ·{' '}
                                {evt.speakers?.length ?? 0} speaker
                                {(evt.speakers?.length ?? 0) === 1 ? '' : 's'}
                              </p>
                              <p className="text-[11px] text-slate-400 mt-0.5">
                                Reg window: {evt.regOpenDate} → {evt.regCloseDate}
                              </p>
                            </td>
                            <td className="py-4 px-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                              {evt.startDate} to {evt.endDate}
                            </td>
                            <td className="py-4 px-3 min-w-[140px]">
                              <div className="flex items-center justify-between text-xs mb-1 tabular-nums">
                                <span className="font-semibold text-slate-700">
                                  {evt.registeredCount} / {evt.maxAttendees}
                                </span>
                                <span className="text-slate-500">{status.pct}%</span>
                              </div>
                              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    status.expired
                                      ? 'bg-red-500'
                                      : status.pct >= 85
                                      ? 'bg-amber-500'
                                      : 'bg-indigo-600'
                                  }`}
                                  style={{ width: `${status.pct}%` }}
                                />
                              </div>
                            </td>
                            <td className="py-4 px-3 whitespace-nowrap">
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold border ${status.badgeClass}`}
                              >
                                {status.label}
                              </span>
                            </td>
                            <td className="py-4 pl-3 text-right whitespace-nowrap">
                              {isConfirmingDelete ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isDeletingEvent}
                                    onClick={() => handleDeleteEvent(evt.id)}
                                    className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    {isDeletingEvent ? 'Deleting...' : 'Confirm'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isDeletingEvent}
                                    onClick={() => setConfirmDeleteEventId(null)}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      populateEditForm(evt);
                                      setActiveSection('speakers');
                                    }}
                                    aria-label={`Edit details and speakers for ${evt.name}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-indigo-200 text-indigo-700 hover:bg-indigo-50 text-xs font-semibold cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Speakers / Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={status.expired}
                                    onClick={() => handleManualExpire(evt.id)}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                                  >
                                    {status.expired ? 'Expired' : 'Expire Now'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteEventId(evt.id)}
                                    aria-label={`Delete ${evt.name}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Delete</span>
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 2B. SPEAKERS & EVENT EDITOR */}
          {activeSection === 'speakers' && (
            <div className="bg-white rounded-xl p-6 card-shadow border border-slate-100 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Event Speakers &amp; Details Editor
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Select an event to customize its dedicated speakers, venue, dates, and registration settings in real time.
                  </p>
                </div>
                {events.length > 0 && (
                  <div className="min-w-[240px]">
                    <label
                      htmlFor="edit-event-selector"
                      className="sr-only"
                    >
                      Select Event to Edit
                    </label>
                    <select
                      id="edit-event-selector"
                      value={editingEventId}
                      onChange={(e) => {
                        const found = events.find((item) => item.id === e.target.value);
                        if (found) populateEditForm(found);
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800"
                    >
                      {events.map((evt) => (
                        <option key={evt.id} value={evt.id}>
                          {evt.name} ({isEventExpired(evt) ? 'Expired' : 'Active'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {events.length === 0 ? (
                <div className="py-10 text-center space-y-3">
                  <p className="text-sm text-slate-600">
                    No events available yet. Create an event first to assign speakers.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveSection('create')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <PlusCircle className="w-4 h-4" aria-hidden="true" />
                    <span>Create Event</span>
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSaveEditedEvent} className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                        Event Name
                      </label>
                      <input
                        type="text"
                        required
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                        Event Venue
                      </label>
                      <input
                        type="text"
                        required
                        value={editVenue}
                        onChange={(e) => setEditVenue(e.target.value)}
                        placeholder="e.g. Main Auditorium, Block A"
                        className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                      Tagline / Subtitle
                    </label>
                    <input
                      type="text"
                      value={editTagline}
                      onChange={(e) => setEditTagline(e.target.value)}
                      placeholder="Innovate · Connect · Inspire"
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div>
                      <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                        Start Date
                      </label>
                      <input
                        type="date"
                        required
                        value={editStart}
                        onChange={(e) => setEditStart(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                        End Date
                      </label>
                      <input
                        type="date"
                        required
                        value={editEnd}
                        onChange={(e) => setEditEnd(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                        Registration Opens
                      </label>
                      <input
                        type="date"
                        required
                        value={editRegOpen}
                        onChange={(e) => setEditRegOpen(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                        Registration Closes
                      </label>
                      <input
                        type="date"
                        required
                        value={editRegClose}
                        onChange={(e) => setEditRegClose(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                        Max Attendees
                      </label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={editMaxAttendees}
                        onChange={(e) => setEditMaxAttendees(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                        Registration Page URL
                      </label>
                      <input
                        type="url"
                        required
                        value={editUrl}
                        onChange={(e) => setEditUrl(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                      n8n Webhook URL
                    </label>
                    <input
                      type="url"
                      required
                      value={editWebhook}
                      onChange={(e) => setEditWebhook(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm font-mono"
                    />
                  </div>

                  <CmsSpeakerEditor
                    speakers={editSpeakers}
                    onChange={setEditSpeakers}
                  />

                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editAutoExpire}
                      onChange={(e) => setEditAutoExpire(e.target.checked)}
                      className="w-4 h-4 rounded text-indigo-600 border-slate-300"
                    />
                    <span className="text-sm font-medium text-slate-700">
                      Enable Auto-Expire when capacity or close date is reached
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={isSavingEdit}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                  >
                    <Save className="w-4 h-4" aria-hidden="true" />
                    <span>{isSavingEdit ? 'Saving to Database...' : 'Save Event & Speakers'}</span>
                  </button>
                </form>
              )}
            </div>
          )}

          {/* 3. CREATE EVENT */}
          {activeSection === 'create' && (
            <div className="bg-white rounded-xl p-6 card-shadow border border-slate-100">
              <h2 className="text-lg font-bold text-slate-900">Create New Event</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure event details, venue, dedicated speakers, registration window, webhook endpoint, and auto-expiry.
              </p>

              <form onSubmit={handleCreateEventSubmit} className="mt-6 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                      Event Name
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Cloud & Systems Hackathon 2026"
                      value={evtName}
                      onChange={(e) => setEvtName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                      Venue
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Innovation Auditorium, Block B"
                      value={evtVenue}
                      onChange={(e) => setEvtVenue(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                    Tagline / Highlight Subtitle
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Build · Ship · Scale"
                    value={evtTagline}
                    onChange={(e) => setEvtTagline(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                      Event Start Date
                    </label>
                    <input
                      type="date"
                      required
                      value={evtStart}
                      onChange={(e) => setEvtStart(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                      Event End Date
                    </label>
                    <input
                      type="date"
                      required
                      value={evtEnd}
                      onChange={(e) => setEvtEnd(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                      Registration Opens
                    </label>
                    <input
                      type="date"
                      required
                      value={evtRegOpen}
                      onChange={(e) => setEvtRegOpen(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                      Registration Closes
                    </label>
                    <input
                      type="date"
                      required
                      value={evtRegClose}
                      onChange={(e) => setEvtRegClose(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                      Max Attendees
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={evtMaxAttendees}
                      onChange={(e) => setEvtMaxAttendees(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                      Registration Page URL
                    </label>
                    <input
                      type="url"
                      required
                      value={evtUrl}
                      onChange={(e) => setEvtUrl(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                    n8n Webhook URL
                  </label>
                  <input
                    type="url"
                    required
                    value={evtWebhook}
                    onChange={(e) => setEvtWebhook(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm font-mono"
                  />
                </div>

                <CmsSpeakerEditor
                  speakers={evtSpeakers}
                  onChange={setEvtSpeakers}
                />

                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={evtAutoExpire}
                    onChange={(e) => setEvtAutoExpire(e.target.checked)}
                    className="w-4 h-4 rounded text-indigo-600 border-slate-300"
                  />
                  <span className="text-sm font-medium text-slate-700">
                    Enable Auto-Expire when capacity or close date is reached
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={isCreatingEvent}
                  className="px-6 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {isCreatingEvent ? 'Saving Event...' : 'Create Event'}
                </button>
              </form>
            </div>
          )}

          {/* 4. CREDENTIALS & GOOGLE WORKSPACE INTEGRATION */}
          {activeSection === 'credentials' && (
            <div className="bg-white rounded-xl p-6 card-shadow border border-slate-100">
              <h2 className="text-lg font-bold text-slate-900">
                Credentials &amp; Google Workspace Integration
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Connect Google Sheets &amp; Gmail via Google Sign-In, or configure n8n, SMTP, and Slack credentials.
              </p>

              {/* Tabs */}
              <div className="mt-5 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
                {(
                  [
                    ['workspace', 'Google Sheets & Gmail'],
                    ['n8n', 'n8n API Key'],
                    ['smtp', 'SMTP'],
                    ['sheets', 'Sheets Service Account'],
                    ['slack', 'Slack Bot Token'],
                  ] as Array<[CredentialTab, string]>
                ).map(([tabId, tabLabel]) => (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => setCredTab(tabId)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      credTab === tabId
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {tabLabel}
                  </button>
                ))}
              </div>

              {/* Tab: Google Workspace */}
              {credTab === 'workspace' && (
                <div className="mt-6 space-y-6">
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Google Workspace Account (Sheets + Gmail)
                      </h3>
                      <p className="text-xs text-slate-600 mt-1">
                        {needsAuth
                          ? 'Sign in with Google to create/append college event registration spreadsheets and send Gmail confirmations.'
                          : `Authenticated as ${workspaceUser?.email}. Access token cached securely in memory.`}
                      </p>
                    </div>
                    {needsAuth ? (
                      <GoogleSignInButton
                        onClick={handleGoogleLogin}
                        disabled={isLoggingIn}
                        label={isLoggingIn ? 'Signing in...' : 'Sign in with Google'}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={handleGoogleLogout}
                        className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Sign Out
                      </button>
                    )}
                  </div>

                  {/* Spreadsheet Picker / Creator */}
                  <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                      <div className="flex-1">
                        <label
                          htmlFor="sheet-id-input"
                          className="block text-sm font-semibold text-slate-800 mb-1.5"
                        >
                          Target Google Spreadsheet URL or ID
                        </label>
                        <input
                          id="sheet-id-input"
                          type="text"
                          placeholder="Paste Google Sheets URL or Spreadsheet ID..."
                          value={sheetInput}
                          onChange={(e) => onSheetInputChange(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleLoadSpreadsheet}
                        disabled={isLoadingSheet}
                        className="px-4 py-2.5 rounded-lg border border-indigo-600 text-indigo-600 hover:bg-indigo-50 text-sm font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {isLoadingSheet ? 'Loading...' : 'Connect Sheet'}
                      </button>
                      <button
                        type="button"
                        onClick={requestCreateSpreadsheet}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer"
                      >
                        <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                        <span>Create New Sheet</span>
                      </button>
                    </div>

                    {sheetMeta && (
                      <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <div>
                            <p className="text-sm font-bold text-slate-900">
                              Connected Sheet: {sheetMeta.title}
                            </p>
                            <p className="text-xs text-slate-500 font-mono">
                              ID: {sheetMeta.spreadsheetId}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <label
                              htmlFor="sheet-tab-select"
                              className="text-xs font-semibold text-slate-700"
                            >
                              Sheet Tab:
                            </label>
                            <select
                              id="sheet-tab-select"
                              value={selectedTabTitle}
                              onChange={(e) => handleTabChange(e.target.value)}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                            >
                              {sheetMeta.sheets.map((s) => (
                                <option key={s.sheetId} value={s.title}>
                                  {s.title}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {sheetPreviewRows.length > 0 && (
                          <div className="overflow-x-auto bg-white rounded-lg border border-slate-200">
                            <table className="w-full text-left text-xs">
                              <tbody>
                                {sheetPreviewRows.slice(0, 6).map((row, rowIdx) => (
                                  <tr
                                    key={rowIdx}
                                    className={
                                      rowIdx === 0
                                        ? 'bg-slate-100 font-bold text-slate-800'
                                        : 'border-t border-slate-100 text-slate-700'
                                    }
                                  >
                                    {row.slice(0, 6).map((cell, cellIdx) => (
                                      <td key={cellIdx} className="px-3 py-2 whitespace-nowrap">
                                        {cell}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Live Connection Health Diagnostics */}
                  <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                          Live Connection Verification (Webhook, Google Workspace &amp; Spreadsheet)
                        </h4>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Test live API reachability, Google OAuth token status, and attached Sheet read access.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={runConnectionDiagnostics}
                        disabled={isRunningDiagnostics}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60 shrink-0"
                      >
                        {isRunningDiagnostics && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        )}
                        <span>{isRunningDiagnostics ? 'Checking...' : 'Run Connection Check'}</span>
                      </button>
                    </div>

                    {diagnosticResults.length > 0 && (
                      <div className="space-y-2 pt-1">
                        {diagnosticResults.map((item) => (
                          <div
                            key={item.label}
                            className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 ${
                              item.ok
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                : 'bg-amber-50 border-amber-200 text-amber-900'
                            }`}
                          >
                            {item.ok ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                            ) : (
                              <XCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            )}
                            <div>
                              <p className="font-semibold">{item.label}</p>
                              <p className="opacity-90 mt-0.5">{item.detail}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Deployment & Credential Setup Guide for Vercel */}
                  <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/50 space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-800">
                      Deployed Domain &amp; Credentials Checklist (college-events-organizer.vercel.app)
                    </h4>
                    <ol className="text-xs text-slate-700 space-y-1.5 list-decimal list-inside leading-relaxed">
                      <li>
                        <span className="font-semibold">Firebase Authorized Domains:</span> Add{' '}
                        <code className="px-1.5 py-0.5 rounded bg-white border border-indigo-200 font-mono text-[11px]">
                          college-events-organizer.vercel.app
                        </code>{' '}
                        in Firebase Console → Authentication → Settings → Authorized domains.
                      </li>
                      <li>
                        <span className="font-semibold">Google OAuth JavaScript Origin:</span> Add{' '}
                        <code className="px-1.5 py-0.5 rounded bg-white border border-indigo-200 font-mono text-[11px]">
                          https://college-events-organizer.vercel.app
                        </code>{' '}
                        under Google Cloud Console → Credentials → OAuth 2.0 Client IDs.
                      </li>
                      <li>
                        <span className="font-semibold">Production Webhook URL:</span>{' '}
                        <code className="px-1.5 py-0.5 rounded bg-white border border-indigo-200 font-mono text-[11px]">
                          https://college-events-organizer.vercel.app/api/webhook/event-register
                        </code>
                      </li>
                      <li>
                        <span className="font-semibold">Vercel Environment Variables:</span> Set{' '}
                        <code className="px-1 py-0.5 rounded bg-white border border-indigo-200 font-mono text-[11px]">
                          VITE_N8N_WEBHOOK_URL
                        </code>
                        ,{' '}
                        <code className="px-1 py-0.5 rounded bg-white border border-indigo-200 font-mono text-[11px]">
                          ADMIN_PASSCODE
                        </code>
                        ,{' '}
                        <code className="px-1 py-0.5 rounded bg-white border border-indigo-200 font-mono text-[11px]">
                          ADMIN_EMAILS
                        </code>
                        , and{' '}
                        <code className="px-1 py-0.5 rounded bg-white border border-indigo-200 font-mono text-[11px]">
                          SESSION_SECRET
                        </code>
                        .
                      </li>
                    </ol>
                  </div>
                </div>
              )}

              {/* Tab: n8n / SMTP / Service Account / Slack */}
              {credTab !== 'workspace' && (
                <div className="mt-6 space-y-4">
                  {credTab === 'n8n' && (
                    <>
                      <div>
                        <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                          n8n Instance / MCP / Webhook URL
                        </label>
                        <input
                          type="url"
                          placeholder="https://college-events.app.n8n.cloud/mcp-server/http"
                          value={credentials.n8n.instanceUrl}
                          onChange={(e) =>
                            setCredentials((p) => ({
                              ...p,
                              n8n: { ...p.n8n, instanceUrl: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                          n8n Access Token / API Key
                        </label>
                        <div className="relative">
                          <input
                            type={showSecrets.n8n ? 'text' : 'password'}
                            placeholder="Bearer access token or n8n_api_..."
                            value={credentials.n8n.apiKey}
                            onChange={(e) =>
                              setCredentials((p) => ({
                                ...p,
                                n8n: { ...p.n8n, apiKey: e.target.value },
                              }))
                            }
                            className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 pr-10 text-sm font-mono"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setShowSecrets((p) => ({ ...p, n8n: !p.n8n }))
                            }
                            aria-label="Toggle n8n API key visibility"
                            className="absolute inset-y-0 right-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            {showSecrets.n8n ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {credTab === 'smtp' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                          SMTP Host
                        </label>
                        <input
                          type="text"
                          value={credentials.smtp.host}
                          onChange={(e) =>
                            setCredentials((p) => ({
                              ...p,
                              smtp: { ...p.smtp, host: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                          Port
                        </label>
                        <input
                          type="text"
                          value={credentials.smtp.port}
                          onChange={(e) =>
                            setCredentials((p) => ({
                              ...p,
                              smtp: { ...p.smtp, port: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                          SMTP Username
                        </label>
                        <input
                          type="text"
                          value={credentials.smtp.username}
                          onChange={(e) =>
                            setCredentials((p) => ({
                              ...p,
                              smtp: { ...p.smtp, username: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                          SMTP App Password
                        </label>
                        <div className="relative">
                          <input
                            type={showSecrets.smtp ? 'text' : 'password'}
                            value={credentials.smtp.password}
                            onChange={(e) =>
                              setCredentials((p) => ({
                                ...p,
                                smtp: { ...p.smtp, password: e.target.value },
                              }))
                            }
                            className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 pr-10 text-sm font-mono"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setShowSecrets((p) => ({ ...p, smtp: !p.smtp }))
                            }
                            aria-label="Toggle SMTP password visibility"
                            className="absolute inset-y-0 right-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            {showSecrets.smtp ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {credTab === 'sheets' && (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                          Service Account Email
                        </label>
                        <input
                          type="email"
                          placeholder="techfest-logger@project.iam.gserviceaccount.com"
                          value={credentials.sheets.serviceAccountEmail}
                          onChange={(e) =>
                            setCredentials((p) => ({
                              ...p,
                              sheets: { ...p.sheets, serviceAccountEmail: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                          Private Key (JSON PEM)
                        </label>
                        <div className="relative">
                          <input
                            type={showSecrets.sheets ? 'text' : 'password'}
                            placeholder="-----BEGIN PRIVATE KEY-----"
                            value={credentials.sheets.privateKey}
                            onChange={(e) =>
                              setCredentials((p) => ({
                                ...p,
                                sheets: { ...p.sheets, privateKey: e.target.value },
                              }))
                            }
                            className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 pr-10 text-sm font-mono"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setShowSecrets((p) => ({ ...p, sheets: !p.sheets }))
                            }
                            aria-label="Toggle private key visibility"
                            className="absolute inset-y-0 right-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            {showSecrets.sheets ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {credTab === 'slack' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                          Slack Bot OAuth Token
                        </label>
                        <div className="relative">
                          <input
                            type={showSecrets.slack ? 'text' : 'password'}
                            placeholder="xoxb-..."
                            value={credentials.slack.botToken}
                            onChange={(e) =>
                              setCredentials((p) => ({
                                ...p,
                                slack: { ...p.slack, botToken: e.target.value },
                              }))
                            }
                            className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 pr-10 text-sm font-mono"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setShowSecrets((p) => ({ ...p, slack: !p.slack }))
                            }
                            aria-label="Toggle Slack token visibility"
                            className="absolute inset-y-0 right-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            {showSecrets.slack ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                          Target Channel
                        </label>
                        <input
                          type="text"
                          value={credentials.slack.channelId}
                          onChange={(e) =>
                            setCredentials((p) => ({
                              ...p,
                              slack: { ...p.slack, channelId: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                        />
                      </div>
                    </div>
                  )}

                  <div className="pt-2 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={isSavingCred}
                      onClick={async () => {
                        setIsSavingCred(true);
                        try {
                          const payloadConfig =
                            credTab === 'n8n'
                              ? credentials.n8n
                              : credTab === 'smtp'
                              ? credentials.smtp
                              : credTab === 'sheets'
                              ? credentials.sheets
                              : credentials.slack;

                          const res = await fetch('/api/admin/credentials', {
                            method: 'POST',
                            headers: {
                              'Content-Type': 'application/json',
                              Authorization: `Bearer ${adminToken}`,
                            },
                            body: JSON.stringify({ type: credTab, config: payloadConfig }),
                          });
                          if (res.status === 401) {
                            onSessionExpired();
                            return;
                          }
                          const json = (await res.json().catch(() => null)) as {
                            ok?: boolean;
                            smtpConfigured?: boolean;
                            message?: string;
                            error?: string;
                          } | null;
                          if (!res.ok || !json?.ok) {
                            const errMsg = json?.error || 'Failed to save credentials';
                            setCredTestStatus((p) => ({
                              ...p,
                              [credTab]: { ok: false, text: errMsg },
                            }));
                            onToast('error', errMsg);
                            return;
                          }
                          setCredTestStatus((p) => ({
                            ...p,
                            [credTab]: {
                              ok: true,
                              text: json.message || 'Saved to server.',
                            },
                          }));
                          onToast('success', `${credTab.toUpperCase()} credentials saved`);
                        } catch {
                          onToast('error', 'Network error saving credentials');
                        } finally {
                          setIsSavingCred(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {isSavingCred && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{isSavingCred ? 'Saving...' : 'Save'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isTestingCred}
                      onClick={handleTestCredentialConnection}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-indigo-600 text-indigo-600 hover:bg-indigo-50 text-xs font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {isTestingCred && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{isTestingCred ? 'Testing...' : 'Test Connection'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCredentials((p) => ({
                          ...p,
                          [credTab]:
                            credTab === 'n8n'
                              ? { apiKey: '', instanceUrl: '', webhookPath: '' }
                              : credTab === 'smtp'
                              ? { host: '', port: '', username: '', password: '', fromEmail: '' }
                              : credTab === 'sheets'
                              ? { serviceAccountEmail: '', privateKey: '', spreadsheetId: '' }
                              : { botToken: '', channelId: '' },
                        }));
                        setCredTestStatus((p) => ({
                          ...p,
                          [credTab]: { ok: true, text: 'Cleared.' },
                        }));
                      }}
                      className="inline-flex items-center gap-1 px-4 py-2 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Clear</span>
                    </button>
                    {credTestStatus[credTab] && (
                      <span
                        className={`text-xs font-medium ${
                          credTestStatus[credTab].ok ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {credTestStatus[credTab].text}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 5. WEBHOOK MONITOR */}
          {activeSection === 'webhook' && (
            <div className="bg-white rounded-xl p-6 card-shadow border border-slate-100 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Webhook Monitor</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Test POST https://college-events-organizer.vercel.app/api/webhook/event-register with presets or custom JSON payloads.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setWebhookPayload(WEBHOOK_PRESETS.full)}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Preset: Full Valid
                  </button>
                  <button
                    type="button"
                    onClick={() => setWebhookPayload(WEBHOOK_PRESETS.minimal)}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Preset: Minimal
                  </button>
                  <button
                    type="button"
                    onClick={() => setWebhookPayload(WEBHOOK_PRESETS.invalid)}
                    className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-700 cursor-pointer"
                  >
                    Preset: Invalid
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="webhook-payload-editor"
                  className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1.5"
                >
                  Request Payload (JSON)
                </label>
                <textarea
                  id="webhook-payload-editor"
                  rows={12}
                  value={webhookPayload}
                  onChange={(e) => setWebhookPayload(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 p-3.5 text-xs font-mono text-slate-900 focus:outline-none focus:border-indigo-600"
                />
              </div>

              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={handleFireWebhook}
                  disabled={isFiringWebhook}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {isFiringWebhook ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{isFiringWebhook ? 'Sending POST...' : 'Fire Webhook Call'}</span>
                </button>
              </div>

              {webhookResponse && (
                <div className="rounded-lg border border-slate-200 bg-slate-900 text-slate-100 p-4">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-700 mb-3">
                    <span className="text-xs font-semibold text-slate-300">HTTP Response</span>
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                        webhookResponse.status === 200
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-red-500/20 text-red-300'
                      }`}
                    >
                      HTTP {webhookResponse.status}
                    </span>
                  </div>
                  <pre className="text-xs font-mono overflow-x-auto leading-relaxed">
                    {JSON.stringify(webhookResponse.body, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          )}

          {/* 6. REGISTRATIONS LIVE TABLE + GOOGLE SHEETS / GMAIL ACTIONS */}
          {activeSection === 'registrations' && (
            <div className="bg-white rounded-xl p-6 card-shadow border border-slate-100 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Live Registrations</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Populated automatically from the public registration form and Webhook Monitor.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    requestSyncToSheets(registrations.filter((r) => !r.sheetSynced))
                  }
                  disabled={registrations.every((r) => r.sheetSynced)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Table2 className="w-4 h-4" aria-hidden="true" />
                  <span>
                    Sync Unsynced to Google Sheets (
                    {registrations.filter((r) => !r.sheetSynced).length})
                  </span>
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      <th className="py-3 pr-4">Attendee</th>
                      <th className="py-3 px-4">Enrolled Event &amp; Track</th>
                      <th className="py-3 px-4">T-Shirt</th>
                      <th className="py-3 px-4">Workspace Status</th>
                      <th className="py-3 pl-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {registrations.map((reg) => (
                      <tr key={reg.id}>
                        <td className="py-3.5 pr-4">
                          <p className="font-semibold text-slate-900">{reg.name}</p>
                          <p className="text-xs text-slate-500">{reg.email}</p>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="inline-block px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold mb-1">
                            {reg.eventName || 'College Summit Event'}
                          </span>
                          <p className="text-xs font-medium text-slate-800">{reg.college}</p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {reg.events.join(', ')}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs font-semibold text-slate-700">
                          {reg.tshirt}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex flex-col gap-1 text-xs">
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                reg.sheetSynced ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              {reg.sheetSynced ? (
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <Database className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              <span>{reg.sheetSynced ? 'Sheet Synced' : 'Not in Sheet'}</span>
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                reg.emailSent ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              {reg.emailSent ? (
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              <span>{reg.emailSent ? 'Email Sent' : 'Email Pending'}</span>
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 pl-4 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => requestSyncToSheets([reg])}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Log Sheet</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => requestSendGmail(reg)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-xs font-semibold text-indigo-700 cursor-pointer"
                            >
                              <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Send Gmail</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 7. MANAGE ADMINS */}
          {activeSection === 'admins' && (
            <div className="space-y-6">
              <div className="bg-white rounded-xl p-6 card-shadow border border-slate-100">
                <div className="pb-4 border-b border-slate-200">
                  <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <UserPlus className="w-5 h-5 text-indigo-600" aria-hidden="true" />
                    <span>Add New CMS Administrator</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Grant EventCMS access via Google Account allowlist or dedicated Email &amp; Password credentials.
                  </p>
                </div>

                <form onSubmit={handleAddAdmin} className="mt-5 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="new-admin-name"
                        className="block text-sm font-semibold text-slate-800 mb-1.5"
                      >
                        Full Name
                      </label>
                      <input
                        id="new-admin-name"
                        type="text"
                        required
                        minLength={2}
                        placeholder="e.g. Dr. Kavita Krishnan"
                        value={newAdminName}
                        onChange={(e) => setNewAdminName(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="new-admin-email"
                        className="block text-sm font-semibold text-slate-800 mb-1.5"
                      >
                        Admin Email
                      </label>
                      <input
                        id="new-admin-email"
                        type="email"
                        required
                        placeholder="co-organizer@college.edu"
                        value={newAdminEmail}
                        onChange={(e) => setNewAdminEmail(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="new-admin-auth-type"
                        className="block text-sm font-semibold text-slate-800 mb-1.5"
                      >
                        Authentication Method
                      </label>
                      <select
                        id="new-admin-auth-type"
                        value={newAdminAuthType}
                        onChange={(e) =>
                          setNewAdminAuthType(
                            e.target.value === 'passcode' ? 'passcode' : 'google'
                          )
                        }
                        className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
                      >
                        <option value="google">Google Sign-In (Allowlist Email)</option>
                        <option value="passcode">CMS Email &amp; Password</option>
                      </select>
                    </div>

                    {newAdminAuthType === 'passcode' && (
                      <div>
                        <label
                          htmlFor="new-admin-password"
                          className="block text-sm font-semibold text-slate-800 mb-1.5"
                        >
                          Initial Password (min 8 chars)
                        </label>
                        <input
                          id="new-admin-password"
                          type="password"
                          required
                          minLength={8}
                          placeholder="Create strong password"
                          value={newAdminPassword}
                          onChange={(e) => setNewAdminPassword(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                        />
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={isSavingAdmin}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {isSavingAdmin ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <UserPlus className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>{isSavingAdmin ? 'Adding Admin...' : 'Add Admin'}</span>
                  </button>
                </form>
              </div>

              <div className="bg-white rounded-xl p-6 card-shadow border border-slate-100">
                <h3 className="text-base font-bold text-slate-900 pb-4 border-b border-slate-200">
                  Authorized Administrators ({admins.length})
                </h3>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                        <th className="py-3 pr-4">Administrator</th>
                        <th className="py-3 px-4">Access Method</th>
                        <th className="py-3 px-4">Added By</th>
                        <th className="py-3 pl-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {admins.map((adm) => (
                        <tr key={adm.id}>
                          <td className="py-3.5 pr-4">
                            <p className="font-semibold text-slate-900">{adm.name}</p>
                            <p className="text-xs text-slate-500">{adm.email}</p>
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                                adm.authType === 'google'
                                  ? 'bg-sky-50 text-sky-700 border-sky-200'
                                  : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              }`}
                            >
                              <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                              <span>
                                {adm.authType === 'google'
                                  ? 'Google Sign-In'
                                  : 'Email & Password'}
                              </span>
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-600">{adm.addedBy}</td>
                          <td className="py-3.5 pl-4 text-right">
                            {adm.isPrimary ? (
                              <span className="text-xs font-semibold text-slate-400">
                                Primary Protected
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleRemoveAdmin(adm)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Remove</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Explicit Confirmation Modal for Google Sheets / Gmail Mutations */}
      <WorkspaceConfirmModal
        action={confirmAction}
        isExecuting={isExecutingAction}
        onCancel={() => setConfirmAction(null)}
        onExecute={executeConfirmedAction}
      />
    </div>
  );
}
