export interface RegistrationPayload {
  eventId: string;
  eventName: string;
  name: string;
  email: string;
  phone: string;
  college: string;
  year: string;
  department: string;
  events: string[];
  tshirt: string;
  dietary: string;
  requirements: string;
  referral: string;
  timestamp: string;
}

export interface StoredRegistration extends RegistrationPayload {
  id: string;
  source: 'public-form' | 'webhook-monitor';
  status: 'Confirmed' | 'Pending';
  emailSent: boolean;
  sheetSynced: boolean;
}

export interface Speaker {
  id: string;
  name: string;
  initials: string;
  role: string;
  topic: string;
  avatarGradient: string;
}

export interface EventRecord {
  id: string;
  name: string;
  tagline: string;
  venue: string;
  startDate: string;
  endDate: string;
  regOpenDate: string;
  regCloseDate: string;
  maxAttendees: number;
  registeredCount: number;
  registrationUrl: string;
  webhookUrl: string;
  autoExpire: boolean;
  manuallyExpired: boolean;
  speakers: Speaker[];
  lastRegistrationId?: string;
  createdAt?: string;
}

export interface ServiceCredentials {
  n8n: {
    apiKey: string;
    instanceUrl: string;
    webhookPath: string;
  };
  smtp: {
    host: string;
    port: string;
    username: string;
    password: string;
    fromEmail: string;
  };
  sheets: {
    serviceAccountEmail: string;
    privateKey: string;
    spreadsheetId: string;
  };
  slack: {
    botToken: string;
    channelId: string;
  };
}

export interface ScheduleSession {
  time: string;
  title: string;
  speaker: string;
  room: string;
}

export interface ScheduleDay {
  dayLabel: string;
  dateLabel: string;
  theme: string;
  sessions: ScheduleSession[];
}

export interface WorkflowNodeSpec {
  id: string;
  lane: number;
  step: string;
  title: string;
  subtitle: string;
  nodeType: string;
  status: 'trigger' | 'logic' | 'action' | 'error' | 'response';
  configSummary: Record<string, string>;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  authType: 'google' | 'passcode';
  isPrimary: boolean;
  addedBy: string;
  createdAt: string;
}
