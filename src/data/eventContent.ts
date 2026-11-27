import {
  EventRecord,
  ScheduleDay,
  Speaker,
  StoredRegistration,
  WorkflowNodeSpec,
} from '../types/event';

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const SPEAKER_GRADIENTS = [
  'from-indigo-600 to-sky-500',
  'from-sky-500 to-indigo-600',
  'from-indigo-700 to-cyan-500',
  'from-blue-600 to-indigo-600',
  'from-violet-600 to-indigo-500',
] as const;

export function deriveSpeakerInitials(name: string): string {
  const cleaned = name
    .replace(/^(dr\.?|prof\.?|mr\.?|ms\.?|mrs\.?)\s+/i, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function parseYmd(ymd: string): { year: number; month: number; day: number } | null {
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return { year: parts[0], month: parts[1], day: parts[2] };
}

function parseEndOfDayMs(ymd: string): number {
  if (!ymd) return Number.NaN;
  return new Date(`${ymd}T23:59:59`).getTime();
}

/**
 * Returns the registration expiration timestamp in ms.
 * Falls back to event endDate if regCloseDate is absent.
 */
export function getRegistrationCloseMs(evt: EventRecord): number {
  const regCloseMs = parseEndOfDayMs(evt.regCloseDate);
  if (Number.isFinite(regCloseMs)) return regCloseMs;
  const endMs = parseEndOfDayMs(evt.endDate);
  return Number.isFinite(endMs) ? endMs : Number.MAX_SAFE_INTEGER;
}

export function isEventExpired(
  evt: EventRecord,
  nowMs: number = Date.now()
): boolean {
  if (evt.manuallyExpired) return true;
  if (!evt.autoExpire) return false;
  if (evt.maxAttendees > 0 && evt.registeredCount >= evt.maxAttendees) return true;

  const regCloseMs = parseEndOfDayMs(evt.regCloseDate);
  if (Number.isFinite(regCloseMs) && regCloseMs < nowMs) return true;

  const endMs = parseEndOfDayMs(evt.endDate);
  return Number.isFinite(endMs) && endMs < nowMs;
}

/**
 * Filters out expired events and orders active events so the event whose
 * registration expires soonest appears first (e.g. 3 days left before 5 days left).
 */
export function sortActiveEventsBySoonestExpiry(
  events: EventRecord[],
  nowMs: number = Date.now()
): EventRecord[] {
  return events
    .filter((evt) => !isEventExpired(evt, nowMs))
    .slice()
    .sort((a, b) => {
      const diff = getRegistrationCloseMs(a) - getRegistrationCloseMs(b);
      if (diff !== 0) return diff;
      return a.startDate.localeCompare(b.startDate) || a.name.localeCompare(b.name);
    });
}

/**
 * Returns the soonest-expiring active event to feature in the Hero banner.
 */
export function selectActiveHeroEvent(
  events: EventRecord[],
  nowMs: number = Date.now()
): EventRecord | null {
  return sortActiveEventsBySoonestExpiry(events, nowMs)[0] ?? null;
}

export function getDaysUntilCloseLabel(
  evt: EventRecord,
  nowMs: number = Date.now()
): string {
  const closeMs = getRegistrationCloseMs(evt);
  if (!Number.isFinite(closeMs) || closeMs === Number.MAX_SAFE_INTEGER) {
    return 'Open';
  }
  const diffMs = Math.max(0, closeMs - nowMs);
  const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (days === 0) return 'Closes today';
  if (days === 1) return '1 day left';
  return `${days} days left`;
}

export function formatShortEventDate(ymd: string): string {
  const p = parseYmd(ymd);
  if (!p) return ymd;
  return `${SHORT_MONTHS[p.month - 1] || ''} ${p.day}, ${p.year}`;
}

export function formatEventDateRange(startDate: string, endDate: string): string {
  const s = parseYmd(startDate);
  const e = parseYmd(endDate);
  if (!s || !e) return `${startDate} – ${endDate}`;
  const sMonth = FULL_MONTHS[s.month - 1] || '';
  const eMonth = FULL_MONTHS[e.month - 1] || '';
  if (s.year === e.year && s.month === e.month && s.day === e.day) {
    return `${sMonth} ${s.day}, ${s.year}`;
  }
  if (s.year === e.year && s.month === e.month) {
    return `${sMonth} ${s.day}–${e.day}, ${s.year}`;
  }
  if (s.year === e.year) {
    return `${SHORT_MONTHS[s.month - 1]} ${s.day} – ${SHORT_MONTHS[e.month - 1]} ${e.day}, ${s.year}`;
  }
  return `${SHORT_MONTHS[s.month - 1]} ${s.day}, ${s.year} – ${SHORT_MONTHS[e.month - 1]} ${e.day}, ${e.year}`;
}

export const YEAR_OPTIONS = [
  '1st',
  '2nd',
  '3rd',
  '4th',
  'Postgraduate',
  'Faculty',
] as const;

export const EVENT_OPTIONS = [
  'Hackathon',
  'AI/ML Workshop',
  'Robotics Expo',
  'Startup Pitch',
  'Cultural Night',
] as const;

export const TSHIRT_SIZES = ['S', 'M', 'L', 'XL', 'XXL'] as const;

export const DIETARY_OPTIONS = [
  'None',
  'Vegetarian',
  'Vegan',
  'Jain',
  'Other',
] as const;

export const DEFAULT_SPEAKERS: Speaker[] = [
  {
    id: 'spk-1',
    name: 'Dr. Kavita Krishnan',
    initials: 'KK',
    role: 'Director of Applied AI, Bengaluru Research Labs',
    topic: 'Foundation Models at the Edge',
    avatarGradient: 'from-indigo-600 to-sky-500',
  },
  {
    id: 'spk-2',
    name: 'Arjun Subramanian',
    initials: 'AS',
    role: 'Principal Robotics Architect, RoboCore Systems',
    topic: 'Autonomous Quadrupeds in Disaster Relief',
    avatarGradient: 'from-sky-500 to-indigo-600',
  },
  {
    id: 'spk-3',
    name: 'Meera Nair',
    initials: 'MN',
    role: 'Co-Founder & CTO, FinStack Infrastructure',
    topic: 'Scaling Zero-Trust Cloud Native Systems',
    avatarGradient: 'from-indigo-700 to-cyan-500',
  },
  {
    id: 'spk-4',
    name: 'Prof. Siddharth Rao',
    initials: 'SR',
    role: 'Chair of Computer Science, National Institute of Tech',
    topic: 'Quantum-Safe Cryptography for 2030',
    avatarGradient: 'from-blue-600 to-indigo-600',
  },
];

export const SCHEDULE_DAYS: ScheduleDay[] = [
  {
    dayLabel: 'Day 1',
    dateLabel: 'Summit Kickoff',
    theme: 'Opening Keynote & Applied AI Track',
    sessions: [
      {
        time: '09:30 AM – 11:00 AM',
        title: 'Opening Keynote: Foundation Models at the Edge',
        speaker: 'Dr. Kavita Krishnan',
        room: 'Main Auditorium, Block A',
      },
      {
        time: '11:30 AM – 01:30 PM',
        title: 'AI/ML Workshop: Quantizing & Deploying Open Weights',
        speaker: 'Dr. Kavita Krishnan & Lab Fellows',
        room: 'Innovation Lab 201, Block B',
      },
      {
        time: '02:30 PM – 06:00 PM',
        title: 'Campus Build Hackathon: Problem Statements & Kickoff',
        speaker: 'Engineering Guild',
        room: 'Central Atrium, Ground Floor',
      },
    ],
  },
  {
    dayLabel: 'Day 2',
    dateLabel: 'Hardware & Cloud',
    theme: 'Robotics, Cloud Architecture & Hardware Expo',
    sessions: [
      {
        time: '10:00 AM – 11:30 AM',
        title: 'Autonomous Quadrupeds in Disaster Relief Operations',
        speaker: 'Arjun Subramanian',
        room: 'Main Auditorium, Block A',
      },
      {
        time: '12:00 PM – 02:30 PM',
        title: 'Robotics Expo: Live Rover & Drone Navigation Trials',
        speaker: 'Campus Robotics Society & Arjun Subramanian',
        room: 'Maker Pavilion, Block C',
      },
      {
        time: '03:15 PM – 05:00 PM',
        title: 'Scaling Zero-Trust Cloud Native Systems',
        speaker: 'Meera Nair',
        room: 'Seminar Hall B2',
      },
    ],
  },
  {
    dayLabel: 'Day 3',
    dateLabel: 'Finals & Showcase',
    theme: 'Security, Venture Pitches & Closing Finale',
    sessions: [
      {
        time: '10:00 AM – 11:30 AM',
        title: 'Quantum-Safe Cryptography for Next-Gen Networks',
        speaker: 'Prof. Siddharth Rao',
        room: 'Main Auditorium, Block A',
      },
      {
        time: '01:30 PM – 04:00 PM',
        title: 'Startup Pitch Finals & Alumni Angel Demo Day',
        speaker: 'Meera Nair & Visiting Founders Panel',
        room: 'Executive Boardroom C1',
      },
      {
        time: '06:00 PM – 09:00 PM',
        title: 'Hackathon Awards Ceremony & Cultural Night Finale',
        speaker: 'Student Council & Guest Performers',
        room: 'Open Air Amphitheatre',
      },
    ],
  },
];

export const INITIAL_EVENTS: EventRecord[] = [
  {
    id: 'evt-ai-sprint-2026',
    name: 'Winter AI Builders Sprint',
    tagline: 'Innovate · Connect · Inspire',
    venue: 'Main Auditorium, Block A',
    startDate: '2026-12-10',
    endDate: '2026-12-12',
    regOpenDate: '2026-11-01',
    regCloseDate: '2026-12-08',
    maxAttendees: 200,
    registeredCount: 148,
    registrationUrl: 'https://college-events-organizer.vercel.app/#registration-section',
    webhookUrl: 'https://college-events-organizer.vercel.app/api/webhook/event-register',
    autoExpire: true,
    manuallyExpired: false,
    speakers: DEFAULT_SPEAKERS,
    lastRegistrationId: 'none',
    createdAt: '2026-11-01T09:00:00.000Z',
  },
];

export const INITIAL_REGISTRATIONS: StoredRegistration[] = [
  {
    id: 'reg-1001',
    eventId: 'evt-ai-sprint-2026',
    eventName: 'Winter AI Builders Sprint',
    name: 'Ananya Deshmukh',
    email: 'ananya.deshmukh@nit.edu.in',
    phone: '+91 98201 44512',
    college: 'National Institute of Technology',
    year: '3rd',
    department: 'Computer Science & Engineering',
    events: ['Hackathon', 'AI/ML Workshop'],
    tshirt: 'M',
    dietary: 'Vegetarian',
    requirements: 'Bringing Linux laptop with CUDA support.',
    referral: 'CAMPUSAI25',
    timestamp: '2026-11-26T14:22:10.000Z',
    source: 'public-form',
    status: 'Confirmed',
    emailSent: true,
    sheetSynced: true,
  },
  {
    id: 'reg-1002',
    eventId: 'evt-ai-sprint-2026',
    eventName: 'Winter AI Builders Sprint',
    name: 'Rohan Kulkarni',
    email: 'rohan.k@iitb-alumni.org',
    phone: '+91 97654 32109',
    college: 'Institute of Engineering & Robotics',
    year: '4th',
    department: 'Mechanical & Mechatronics',
    events: ['Robotics Expo', 'Startup Pitch'],
    tshirt: 'L',
    dietary: 'None',
    requirements: '',
    referral: '',
    timestamp: '2026-11-26T16:48:05.000Z',
    source: 'public-form',
    status: 'Confirmed',
    emailSent: false,
    sheetSynced: false,
  },
];

export const N8N_WORKFLOW_NODES: WorkflowNodeSpec[] = [
  {
    id: 'node-webhook',
    lane: 1,
    step: '01',
    title: 'Webhook Trigger',
    subtitle: 'POST /api/webhook/event-register',
    nodeType: 'n8n-nodes-base.webhook',
    status: 'trigger',
    configSummary: {
      'HTTP Method': 'POST',
      Endpoint: 'https://college-events-organizer.vercel.app/api/webhook/event-register',
      'Response Mode': 'Using Respond to Webhook Node',
      Authentication: 'None (Public Form Endpoint)',
    },
  },
  {
    id: 'node-validate',
    lane: 2,
    step: '02',
    title: 'Payload Validation',
    subtitle: 'Schema & field checks (IF / Code)',
    nodeType: 'n8n-nodes-base.if',
    status: 'logic',
    configSummary: {
      'Required Keys': 'eventId, eventName, name, email, phone, college, year, department, events[], tshirt',
      'Email Pattern': '/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/',
      'Phone Digits': '10–13 numeric digits',
      'Branching': 'True → Gmail + Sheets | False → HTTP 400 Error Path',
    },
  },
  {
    id: 'node-gmail',
    lane: 3,
    step: '03A',
    title: 'Gmail / SMTP Confirmation',
    subtitle: 'Send attendee ticket email',
    nodeType: 'n8n-nodes-base.gmail',
    status: 'action',
    configSummary: {
      Resource: 'Message',
      Operation: 'Send',
      To: '={{ $json.body.email }}',
      Subject: 'Confirmation: {{ $json.body.eventName }}',
    },
  },
  {
    id: 'node-sheets',
    lane: 3,
    step: '03B',
    title: 'Google Sheets Log',
    subtitle: 'Append row with Event Name',
    nodeType: 'n8n-nodes-base.googleSheets',
    status: 'action',
    configSummary: {
      Operation: 'Append Row',
      Document: 'College Event Registrations',
      Columns: 'timestamp, eventName, name, email, phone, college, year, department, events, tshirt, dietary',
    },
  },
  {
    id: 'node-merge',
    lane: 4,
    step: '04',
    title: 'Merge Branches',
    subtitle: 'Wait for Gmail & Sheets completion',
    nodeType: 'n8n-nodes-base.merge',
    status: 'logic',
    configSummary: {
      Mode: 'Combine',
      'Combine By': 'Combine By Position',
      'Input Count': '2 (Gmail + Google Sheets)',
    },
  },
  {
    id: 'node-slack',
    lane: 5,
    step: '05',
    title: 'Slack Organizer Alert',
    subtitle: 'Post summary to #techfest-registrations',
    nodeType: 'n8n-nodes-base.slack',
    status: 'action',
    configSummary: {
      Resource: 'Message',
      Channel: '#techfest-registrations',
      Text: 'New {{ $json.eventName }} registration: {{ $json.name }} ({{ $json.college }})',
    },
  },
  {
    id: 'node-respond-200',
    lane: 5,
    step: '06',
    title: 'HTTP 200 Response',
    subtitle: 'Return confirmation JSON to client',
    nodeType: 'n8n-nodes-base.respondToWebhook',
    status: 'response',
    configSummary: {
      'Response Code': '200',
      'Respond With': 'JSON',
      Body: '{ "status": "confirmed", "id": "{{ $json.id }}" }',
    },
  },
  {
    id: 'node-respond-400',
    lane: 2,
    step: 'ERR',
    title: 'HTTP 400 Error Path',
    subtitle: 'Invalid payload → log & reject',
    nodeType: 'n8n-nodes-base.respondToWebhook',
    status: 'error',
    configSummary: {
      'Response Code': '400',
      Trigger: 'Dashed red validation failure branch',
      Body: '{ "status": "error", "message": "Invalid registration payload" }',
    },
  },
];
