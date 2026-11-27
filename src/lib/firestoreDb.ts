import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  DEFAULT_SPEAKERS,
  INITIAL_EVENTS,
  SPEAKER_GRADIENTS,
  deriveSpeakerInitials,
} from '../data/eventContent';
import {
  AdminUser,
  EventRecord,
  RegistrationPayload,
  Speaker,
  StoredRegistration,
} from '../types/event';
import { auth, db } from './firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return false;
  }
}

export function normalizeAdminEmailId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 128);
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || `id_${Date.now().toString(36)}`;
}

function sanitizeSpeakers(speakers: Speaker[]): Speaker[] {
  return speakers.slice(0, 20).map((spk, idx) => {
    const cleanName = String(spk.name || 'Guest Speaker').trim().slice(0, 120);
    return {
      id: sanitizeId(spk.id || `spk-${Date.now().toString(36)}-${idx}`),
      name: cleanName || 'Guest Speaker',
      initials: (spk.initials || deriveSpeakerInitials(cleanName)).slice(0, 6),
      role: String(spk.role || '').trim().slice(0, 160),
      topic: String(spk.topic || '').trim().slice(0, 160),
      avatarGradient: (
        spk.avatarGradient || SPEAKER_GRADIENTS[idx % SPEAKER_GRADIENTS.length]
      ).slice(0, 80),
    };
  });
}

function toFirestoreEventDoc(evt: EventRecord): Record<string, unknown> {
  return {
    id: sanitizeId(evt.id),
    name: evt.name.trim().slice(0, 160),
    tagline: (evt.tagline || 'Innovate · Connect · Inspire').trim().slice(0, 160),
    venue: (evt.venue || 'Main Auditorium, Block A').trim().slice(0, 160),
    startDate: evt.startDate.slice(0, 10),
    endDate: evt.endDate.slice(0, 10),
    regOpenDate: evt.regOpenDate.slice(0, 10),
    regCloseDate: evt.regCloseDate.slice(0, 10),
    maxAttendees: Math.max(1, Math.min(100000, Math.trunc(Number(evt.maxAttendees) || 250))),
    registeredCount: Math.max(0, Math.min(100000, Math.trunc(Number(evt.registeredCount) || 0))),
    registrationUrl: (
      evt.registrationUrl || 'https://college-events-organizer.vercel.app/#registration-section'
    ).slice(0, 500),
    autoExpire: Boolean(evt.autoExpire),
    manuallyExpired: Boolean(evt.manuallyExpired),
    speakers: sanitizeSpeakers(Array.isArray(evt.speakers) ? evt.speakers : []),
    lastRegistrationId: sanitizeId(evt.lastRegistrationId || 'none'),
    createdAt: (evt.createdAt || new Date().toISOString()).slice(0, 40),
  };
}

function mapDocToEvent(data: Record<string, unknown>, webhookUrl = ''): EventRecord {
  const rawSpeakers = Array.isArray(data.speakers)
    ? (data.speakers as Speaker[])
    : DEFAULT_SPEAKERS;
  return {
    id: String(data.id || ''),
    name: String(data.name || ''),
    tagline: typeof data.tagline === 'string' && data.tagline ? data.tagline : 'Innovate · Connect · Inspire',
    venue: typeof data.venue === 'string' && data.venue ? data.venue : 'Main Auditorium, Block A',
    startDate: String(data.startDate || ''),
    endDate: String(data.endDate || ''),
    regOpenDate: String(data.regOpenDate || ''),
    regCloseDate: String(data.regCloseDate || ''),
    maxAttendees: Number(data.maxAttendees) || 250,
    registeredCount: Number(data.registeredCount) || 0,
    registrationUrl: String(data.registrationUrl || ''),
    webhookUrl,
    autoExpire: Boolean(data.autoExpire),
    manuallyExpired: Boolean(data.manuallyExpired),
    speakers: rawSpeakers,
    lastRegistrationId: String(data.lastRegistrationId || 'none'),
    createdAt: String(data.createdAt || ''),
  };
}

export async function fetchPublicEventsFromFirestore(): Promise<{
  events: EventRecord[];
  seeded: boolean;
}> {
  const path = 'events';
  try {
    let seedExists = false;
    try {
      const seedSnap = await getDocFromServer(doc(db, 'appConfig', 'seedState'));
      seedExists = seedSnap.exists() && Boolean(seedSnap.data()?.seeded);
    } catch {
      seedExists = false;
    }

    const q = query(collection(db, path), orderBy('createdAt', 'desc'));
    let snapshot;
    try {
      snapshot = await getDocsFromServer(q);
    } catch {
      snapshot = await getDocs(q);
    }

    const events = snapshot.docs.map((d) => mapDocToEvent(d.data(), ''));
    if (!seedExists && events.length === 0) {
      return { events: INITIAL_EVENTS, seeded: false };
    }
    return { events, seeded: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function ensureSeedStateInitialized(): Promise<void> {
  if (!auth.currentUser) return;
  const seedRef = doc(db, 'appConfig', 'seedState');
  try {
    const seedSnap = await getDocFromServer(seedRef);
    if (seedSnap.exists()) return;

    const existingEventsSnap = await getDocsFromServer(collection(db, 'events'));
    if (existingEventsSnap.empty) {
      const eventBatch = writeBatch(db);
      for (const evt of INITIAL_EVENTS) {
        const cleanId = sanitizeId(evt.id);
        eventBatch.set(doc(db, 'events', cleanId), toFirestoreEventDoc(evt));
      }
      await eventBatch.commit();

      const configBatch = writeBatch(db);
      for (const evt of INITIAL_EVENTS) {
        const cleanId = sanitizeId(evt.id);
        if (evt.webhookUrl) {
          configBatch.set(doc(db, 'eventConfigs', cleanId), {
            eventId: cleanId,
            webhookUrl: evt.webhookUrl.slice(0, 500),
            updatedAt: new Date().toISOString().slice(0, 40),
          });
        }
      }
      configBatch.set(seedRef, {
        seeded: true,
        seededAt: new Date().toISOString().slice(0, 40),
      });
      await configBatch.commit();
      return;
    }

    await setDoc(seedRef, {
      seeded: true,
      seededAt: new Date().toISOString().slice(0, 40),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'appConfig/seedState');
  }
}

/**
 * Attaches real-time Firestore listeners once Firebase Auth is ready.
 * Keeps events, webhook configs, registrations, and admins synchronized live.
 */
export function subscribeAdminFirestoreData(handlers: {
  onEvents: (events: EventRecord[]) => void;
  onRegistrations: (registrations: StoredRegistration[]) => void;
  onAdmins: (admins: AdminUser[]) => void;
  onError?: (err: unknown) => void;
}): () => void {
  if (!auth.currentUser) {
    return () => {};
  }

  let latestEventDocs: Array<{ id: string; data: Record<string, unknown> }> = [];
  const webhookByEvent = new Map<string, string>();

  const emitMergedEvents = () => {
    const merged = latestEventDocs.map((item) =>
      mapDocToEvent(item.data, webhookByEvent.get(item.id) || '')
    );
    handlers.onEvents(merged);
  };

  ensureSeedStateInitialized().catch((err) => handlers.onError?.(err));

  const unsubEvents = onSnapshot(
    query(collection(db, 'events'), orderBy('createdAt', 'desc')),
    (snapshot) => {
      latestEventDocs = snapshot.docs.map((d) => ({
        id: d.id,
        data: d.data(),
      }));
      emitMergedEvents();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'events');
      } catch (wrapped) {
        handlers.onError?.(wrapped);
      }
    }
  );

  const unsubConfigs = onSnapshot(
    collection(db, 'eventConfigs'),
    (snapshot) => {
      webhookByEvent.clear();
      snapshot.docs.forEach((d) => {
        const val = d.data().webhookUrl;
        if (typeof val === 'string') {
          webhookByEvent.set(d.id, val);
        }
      });
      emitMergedEvents();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'eventConfigs');
      } catch (wrapped) {
        handlers.onError?.(wrapped);
      }
    }
  );

  const unsubRegs = onSnapshot(
    query(collection(db, 'registrations'), orderBy('timestamp', 'desc')),
    (snapshot) => {
      handlers.onRegistrations(
        snapshot.docs.map((d) => d.data() as StoredRegistration)
      );
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'registrations');
      } catch (wrapped) {
        handlers.onError?.(wrapped);
      }
    }
  );

  const unsubAdmins = onSnapshot(
    collection(db, 'admins'),
    (snapshot) => {
      handlers.onAdmins(snapshot.docs.map((d) => d.data() as AdminUser));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'admins');
      } catch (wrapped) {
        handlers.onError?.(wrapped);
      }
    }
  );

  return () => {
    unsubEvents();
    unsubConfigs();
    unsubRegs();
    unsubAdmins();
  };
}

export async function createEventInFirestore(
  eventInput: Omit<
    EventRecord,
    'id' | 'registeredCount' | 'manuallyExpired' | 'lastRegistrationId' | 'createdAt'
  >
): Promise<EventRecord> {
  const id = `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const createdAt = new Date().toISOString().slice(0, 40);
  const fullEvent: EventRecord = {
    id,
    name: eventInput.name.trim().slice(0, 160),
    tagline: (eventInput.tagline || 'Innovate · Connect · Inspire').trim().slice(0, 160),
    venue: (eventInput.venue || 'Main Auditorium, Block A').trim().slice(0, 160),
    startDate: eventInput.startDate,
    endDate: eventInput.endDate,
    regOpenDate: eventInput.regOpenDate || eventInput.startDate,
    regCloseDate: eventInput.regCloseDate || eventInput.endDate,
    maxAttendees: Math.max(1, Math.min(100000, Math.trunc(eventInput.maxAttendees) || 250)),
    registeredCount: 0,
    registrationUrl:
      eventInput.registrationUrl ||
      'https://college-events-organizer.vercel.app/#registration-section',
    webhookUrl:
      eventInput.webhookUrl ||
      'https://college-events-organizer.vercel.app/api/webhook/event-register',
    autoExpire: Boolean(eventInput.autoExpire),
    manuallyExpired: false,
    speakers: sanitizeSpeakers(eventInput.speakers || []),
    lastRegistrationId: 'none',
    createdAt,
  };

  try {
    const seedRef = doc(db, 'appConfig', 'seedState');
    const seedSnap = await getDocFromServer(seedRef).catch(() => null);
    await setDoc(doc(db, 'events', id), toFirestoreEventDoc(fullEvent));

    const batch = writeBatch(db);
    batch.set(doc(db, 'eventConfigs', id), {
      eventId: id,
      webhookUrl: fullEvent.webhookUrl.slice(0, 500),
      updatedAt: createdAt,
    });
    if (!seedSnap || !seedSnap.exists()) {
      batch.set(seedRef, { seeded: true, seededAt: createdAt });
    }
    await batch.commit();
    return fullEvent;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `events/${id}`);
  }
}

export async function updateEventInFirestore(
  eventId: string,
  updates: Partial<
    Pick<
      EventRecord,
      | 'name'
      | 'tagline'
      | 'venue'
      | 'startDate'
      | 'endDate'
      | 'regOpenDate'
      | 'regCloseDate'
      | 'maxAttendees'
      | 'registrationUrl'
      | 'autoExpire'
      | 'manuallyExpired'
      | 'speakers'
    >
  >,
  webhookUrl?: string
): Promise<void> {
  const path = `events/${eventId}`;
  try {
    const eventRef = doc(db, 'events', eventId);
    const snap = await getDocFromServer(eventRef);
    if (!snap.exists()) {
      throw new Error('Event document not found in Firestore.');
    }
    const existing = mapDocToEvent(snap.data());
    const merged: EventRecord = {
      ...existing,
      ...updates,
      speakers:
        updates.speakers !== undefined
          ? sanitizeSpeakers(updates.speakers)
          : existing.speakers,
    };

    const batch = writeBatch(db);
    batch.update(eventRef, {
      name: merged.name.trim().slice(0, 160),
      tagline: merged.tagline.trim().slice(0, 160),
      venue: (merged.venue || 'Main Auditorium, Block A').trim().slice(0, 160),
      startDate: merged.startDate.slice(0, 10),
      endDate: merged.endDate.slice(0, 10),
      regOpenDate: merged.regOpenDate.slice(0, 10),
      regCloseDate: merged.regCloseDate.slice(0, 10),
      maxAttendees: Math.max(1, Math.min(100000, Math.trunc(Number(merged.maxAttendees) || 250))),
      registrationUrl: (
        merged.registrationUrl ||
        'https://college-events-organizer.vercel.app/#registration-section'
      ).slice(0, 500),
      autoExpire: Boolean(merged.autoExpire),
      manuallyExpired: Boolean(merged.manuallyExpired),
      speakers: merged.speakers,
    });

    if (typeof webhookUrl === 'string') {
      const cfgRef = doc(db, 'eventConfigs', eventId);
      const cfgSnap = await getDocFromServer(cfgRef).catch(() => null);
      const cleanWebhook = webhookUrl.trim().slice(0, 500);
      const updatedAt = new Date().toISOString().slice(0, 40);
      if (cfgSnap && cfgSnap.exists()) {
        batch.update(cfgRef, { webhookUrl: cleanWebhook, updatedAt });
      } else {
        batch.set(cfgRef, { eventId, webhookUrl: cleanWebhook, updatedAt });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function expireEventInFirestore(eventId: string): Promise<void> {
  const path = `events/${eventId}`;
  try {
    await updateDoc(doc(db, 'events', eventId), { manuallyExpired: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteEventInFirestore(eventId: string): Promise<void> {
  const path = `events/${eventId}`;
  try {
    const seedRef = doc(db, 'appConfig', 'seedState');
    const seedSnap = await getDocFromServer(seedRef).catch(() => null);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'events', eventId));
    batch.delete(doc(db, 'eventConfigs', eventId));
    if (!seedSnap || !seedSnap.exists()) {
      batch.set(seedRef, {
        seeded: true,
        seededAt: new Date().toISOString().slice(0, 40),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export class DuplicateRegistrationError extends Error {
  constructor(message = 'You are already registered for this event.') {
    super(message);
    this.name = 'DuplicateRegistrationError';
  }
}

export function buildDeterministicRegistrationId(
  eventId: string,
  email: string
): string {
  const cleanEvent = sanitizeId(eventId).slice(0, 48);
  const cleanEmail = normalizeAdminEmailId(email).slice(0, 70);
  return `reg-${cleanEvent}-${cleanEmail}`.slice(0, 128);
}

export async function submitRegistrationToFirestore(
  payload: RegistrationPayload,
  source: 'public-form' | 'webhook-monitor' = 'public-form',
  providedId?: string
): Promise<StoredRegistration | null> {
  const cleanEventId = sanitizeId(payload.eventId);
  const regId = sanitizeId(
    providedId ||
      (source === 'public-form'
        ? buildDeterministicRegistrationId(cleanEventId, payload.email)
        : `reg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`)
  );

  const eventRef = doc(db, 'events', cleanEventId);
  let eventSnap;
  try {
    eventSnap = await getDocFromServer(eventRef);
  } catch {
    return null;
  }

  if (!eventSnap.exists()) {
    return null;
  }

  const regRef = doc(db, 'registrations', regId);
  if (source === 'public-form') {
    try {
      const existingReg = await getDocFromServer(regRef);
      if (existingReg.exists()) {
        throw new DuplicateRegistrationError(
          `You are already registered for ${payload.eventName || 'this event'} with ${payload.email.trim()}.`
        );
      }
    } catch (err) {
      if (err instanceof DuplicateRegistrationError) {
        throw err;
      }
      // Non-admin public visitors cannot read registrations/{regId};
      // Firestore security rules below atomically reject duplicate regId writes.
    }
  }

  const eventData = eventSnap.data();
  const currentCount = Number(eventData.registeredCount) || 0;
  const maxAttendees = Number(eventData.maxAttendees) || 250;

  const record: StoredRegistration = {
    id: regId,
    eventId: cleanEventId,
    eventName: payload.eventName.trim().slice(0, 160),
    name: payload.name.trim().slice(0, 120),
    email: payload.email.trim().toLowerCase().slice(0, 160),
    phone: payload.phone.trim().slice(0, 30),
    college: payload.college.trim().slice(0, 160),
    year: payload.year.trim().slice(0, 40),
    department: payload.department.trim().slice(0, 120),
    events: payload.events.slice(0, 10).map((item) => String(item).slice(0, 80)),
    tshirt: payload.tshirt.slice(0, 4),
    dietary: payload.dietary.trim().slice(0, 40),
    requirements: payload.requirements.trim().slice(0, 300),
    referral: payload.referral.trim().slice(0, 64),
    timestamp: (payload.timestamp || new Date().toISOString()).slice(0, 40),
    source,
    status: 'Confirmed',
    emailSent: false,
    sheetSynced: false,
  };

  try {
    const batch = writeBatch(db);
    batch.set(regRef, record);
    if (!eventData.manuallyExpired && currentCount < maxAttendees) {
      batch.update(eventRef, {
        registeredCount: currentCount + 1,
        lastRegistrationId: regId,
      });
    }
    await batch.commit();
    return record;
  } catch (error: unknown) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    if (
      source === 'public-form' &&
      (code === 'permission-denied' || code === 'already-exists')
    ) {
      throw new DuplicateRegistrationError(
        `You are already registered for ${payload.eventName || 'this event'} with ${payload.email.trim()}.`
      );
    }
    handleFirestoreError(error, OperationType.WRITE, `registrations/${regId}`);
  }
}

export async function updateRegistrationStatusInFirestore(
  regId: string,
  patch: Partial<Pick<StoredRegistration, 'emailSent' | 'sheetSynced' | 'status'>>
): Promise<void> {
  const path = `registrations/${regId}`;
  try {
    const docRef = doc(db, 'registrations', regId);
    const snap = await getDocFromServer(docRef);
    if (!snap.exists()) return;
    await updateDoc(docRef, patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveAdminToFirestore(admin: AdminUser): Promise<void> {
  const docId = normalizeAdminEmailId(admin.email);
  const path = `admins/${docId}`;
  try {
    await setDoc(doc(db, 'admins', docId), {
      id: docId,
      name: admin.name.trim().slice(0, 120),
      email: admin.email.trim().toLowerCase().slice(0, 160),
      authType: admin.authType,
      isPrimary: Boolean(admin.isPrimary),
      addedBy: admin.addedBy.slice(0, 160),
      createdAt: admin.createdAt.slice(0, 40),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteAdminFromFirestore(adminEmailOrId: string): Promise<void> {
  const docId = adminEmailOrId.includes('@')
    ? normalizeAdminEmailId(adminEmailOrId)
    : sanitizeId(adminEmailOrId);
  const path = `admins/${docId}`;
  try {
    await deleteDoc(doc(db, 'admins', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
