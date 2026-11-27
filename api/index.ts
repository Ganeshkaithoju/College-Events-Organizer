import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { type NextFunction, type Request, type Response } from 'express';

interface ServerRegistration {
  id: string;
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
  source: 'public-form' | 'webhook-monitor';
  status: 'Confirmed' | 'Pending';
  emailSent: boolean;
  sheetSynced: boolean;
}

interface ServerSpeaker {
  id: string;
  name: string;
  initials: string;
  role: string;
  topic: string;
  avatarGradient: string;
}

interface ServerEventRecord {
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
  speakers: ServerSpeaker[];
}

interface AdminSessionPayload {
  sub: string;
  role: 'admin';
  method: 'google' | 'passcode';
  exp: number;
}

interface ServerAdminRecord {
  id: string;
  name: string;
  email: string;
  authType: 'google' | 'passcode';
  passwordHash?: string;
  passwordSalt?: string;
  isPrimary: boolean;
  addedBy: string;
  createdAt: string;
}

interface AuthenticatedRequest extends Request {
  adminSession?: AdminSessionPayload;
}

interface ServerN8nConfig {
  instanceUrl: string;
  apiKey: string;
  webhookPath: string;
}

const savedCredentials: {
  n8n: ServerN8nConfig;
  slack: { botToken: string; channelId: string };
  sheets: { serviceAccountEmail: string; privateKey: string; spreadsheetId: string };
} = {
  n8n: {
    instanceUrl: (
      process.env.N8N_WEBHOOK_URL ||
      process.env.N8N_MCP_URL ||
      process.env.VITE_N8N_WEBHOOK_URL ||
      ''
    ).trim(),
    apiKey: (process.env.N8N_MCP_TOKEN || process.env.N8N_API_KEY || '').trim(),
    webhookPath: '/api/webhook/event-register',
  },
  slack: {
    botToken: (process.env.SLACK_BOT_TOKEN || '').trim(),
    channelId: (process.env.SLACK_CHANNEL_ID || '#techfest-registrations').trim(),
  },
  sheets: {
    serviceAccountEmail: '',
    privateKey: '',
    spreadsheetId: '',
  },
};

interface McpToolDefinition {
  name: string;
  description?: string;
  inputSchema?: {
    properties?: Record<string, unknown>;
    required?: string[];
  };
}

function parseMcpJsonRpcResponse(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  // Handle text/event-stream SSE responses (`data: {...}`)
  const lines = trimmed.split(/\r?\n/);
  let lastParsed: Record<string, unknown> | null = null;
  for (const line of lines) {
    if (line.startsWith('data:')) {
      const payload = line.slice(5).trim();
      if (payload && payload !== '[DONE]') {
        try {
          lastParsed = JSON.parse(payload) as Record<string, unknown>;
        } catch {
          // Continue scanning SSE events
        }
      }
    }
  }
  return lastParsed;
}

async function postMcpRpc(
  mcpUrl: string,
  bearerToken: string,
  sessionId: string | null,
  body: Record<string, unknown>
): Promise<{
  ok: boolean;
  status: number;
  sessionId: string | null;
  json: Record<string, unknown> | null;
  rawText: string;
}> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  if (sessionId) {
    headers['mcp-session-id'] = sessionId;
  }
  const res = await fetch(mcpUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const nextSessionId = res.headers.get('mcp-session-id') || sessionId;
  const rawText = await res.text().catch(() => '');
  const json = parseMcpJsonRpcResponse(rawText);
  return { ok: res.ok, status: res.status, sessionId: nextSessionId, json, rawText };
}

async function listN8nMcpTools(
  mcpUrl: string,
  bearerToken: string
): Promise<{ ok: boolean; status: number; sessionId: string | null; tools: McpToolDefinition[]; error?: string }> {
  const initRes = await postMcpRpc(mcpUrl, bearerToken, null, {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'college-events-organizer', version: '1.0.0' },
    },
  });

  if (!initRes.ok) {
    const rpcErr = (initRes.json?.error as { message?: string } | undefined)?.message;
    return {
      ok: false,
      status: initRes.status,
      sessionId: initRes.sessionId,
      tools: [],
      error: rpcErr || `n8n MCP initialize failed with HTTP ${initRes.status}`,
    };
  }

  // Best-effort initialized notification
  await postMcpRpc(mcpUrl, bearerToken, initRes.sessionId, {
    jsonrpc: '2.0',
    method: 'notifications/initialized',
    params: {},
  }).catch(() => null);

  const listRes = await postMcpRpc(mcpUrl, bearerToken, initRes.sessionId, {
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list',
    params: {},
  });

  if (!listRes.ok || listRes.json?.error) {
    const rpcErr = (listRes.json?.error as { message?: string } | undefined)?.message;
    return {
      ok: false,
      status: listRes.status,
      sessionId: listRes.sessionId,
      tools: [],
      error: rpcErr || `n8n MCP tools/list failed with HTTP ${listRes.status}`,
    };
  }

  const result = (listRes.json?.result || {}) as { tools?: McpToolDefinition[] };
  return {
    ok: true,
    status: listRes.status,
    sessionId: listRes.sessionId,
    tools: Array.isArray(result.tools) ? result.tools : [],
  };
}

function buildMcpToolArguments(
  tool: McpToolDefinition,
  registration: ServerRegistration
): Record<string, unknown> {
  const props = tool.inputSchema?.properties;
  if (!props || Object.keys(props).length === 0) {
    return { ...registration };
  }

  const args: Record<string, unknown> = { ...registration };
  const summaryText = JSON.stringify({
    action: 'send_confirmation_email',
    registrationId: registration.id,
    eventId: registration.eventId,
    eventName: registration.eventName,
    name: registration.name,
    email: registration.email,
    phone: registration.phone,
    college: registration.college,
    year: registration.year,
    department: registration.department,
    events: registration.events,
    tshirt: registration.tshirt,
    dietary: registration.dietary,
    timestamp: registration.timestamp,
  });

  for (const key of ['input', 'chatInput', 'query', 'message', 'prompt', 'body', 'payload']) {
    if (key in props) {
      args[key] = summaryText;
    }
  }
  return args;
}

async function triggerN8nMcpEmail(
  mcpUrl: string,
  bearerToken: string,
  registration: ServerRegistration
): Promise<{ attempted: boolean; ok: boolean; status?: number; toolName?: string; error?: string }> {
  const listed = await listN8nMcpTools(mcpUrl, bearerToken);
  if (!listed.ok) {
    return { attempted: true, ok: false, status: listed.status, error: listed.error };
  }
  if (listed.tools.length === 0) {
    return {
      attempted: true,
      ok: false,
      status: listed.status,
      error: 'n8n MCP server returned 0 available tools.',
    };
  }

  const preferredTool =
    listed.tools.find((t) =>
      /email|mail|register|registration|confirm|event|send/i.test(
        `${t.name} ${t.description || ''}`
      )
    ) || listed.tools[0];

  const callRes = await postMcpRpc(mcpUrl, bearerToken, listed.sessionId, {
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: preferredTool.name,
      arguments: buildMcpToolArguments(preferredTool, registration),
    },
  });

  const resultObj = (callRes.json?.result || {}) as { isError?: boolean };
  const rpcErr = (callRes.json?.error as { message?: string } | undefined)?.message;
  const ok = callRes.ok && !rpcErr && !resultObj.isError;

  return {
    attempted: true,
    ok,
    status: callRes.status,
    toolName: preferredTool.name,
    ...(ok ? {} : { error: rpcErr || `MCP tool "${preferredTool.name}" returned an error` }),
  };
}

const addedAdmins: ServerAdminRecord[] = [];
const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

// Session signing key from env or ephemeral per-process 32-byte random fallback
const SESSION_SIGNING_KEY = process.env.SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.SESSION_SECRET).digest()
  : crypto.randomBytes(32);

function loadFirebaseConfigFromDisk(): { apiKey: string; projectId: string } {
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(process.cwd(), '..', 'firebase-applet-config.json'),
  ];
  for (const fbPath of candidates) {
    try {
      if (fs.existsSync(fbPath)) {
        const parsed = JSON.parse(fs.readFileSync(fbPath, 'utf-8')) as {
          apiKey?: unknown;
          projectId?: unknown;
        };
        return {
          apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
          projectId: typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '',
        };
      }
    } catch {
      // Try next candidate path
    }
  }
  return { apiKey: '', projectId: '' };
}

const diskFirebaseConfig = loadFirebaseConfigFromDisk();
const firebaseApiKey =
  (process.env.FIREBASE_API_KEY || '').trim() || diskFirebaseConfig.apiKey;
const firebaseProjectId =
  (process.env.FIREBASE_PROJECT_ID || '').trim() ||
  diskFirebaseConfig.projectId ||
  'gen-lang-client-0865727323';

function getAllowedAdminEmails(): string[] {
  const raw = process.env.ADMIN_EMAILS || 'Ganeshkaithoju123@gmail.com';
  return raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

// In-memory first-run claimed passcode hash (only used when ADMIN_PASSCODE env var is unset)
let claimedAdminHash: { salt: string; hash: string } | null = null;

function hashPasswordScrypt(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signAdminToken(payload: Omit<AdminSessionPayload, 'exp'>): string {
  const fullPayload: AdminSessionPayload = {
    ...payload,
    exp: Date.now() + 8 * 60 * 60 * 1000, // 8 hours
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyAdminToken(token: string): AdminSessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encoded)
    .digest('base64url');
  if (!safeEqualStrings(providedSig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as AdminSessionPayload;
    if (parsed.role !== 'admin' || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Admin authentication required' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const session = verifyAdminToken(token);
  if (!session) {
    res.status(401).json({ error: 'Invalid or expired admin session' });
    return;
  }
  req.adminSession = session;
  next();
}

// Cryptographic Firebase ID token verification fallback using Google's public x509 certificates
let cachedGoogleCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function verifyFirebaseJwtWithGoogleCerts(
  idToken: string,
  projectId: string
): Promise<{ email: string; emailVerified: boolean } | null> {
  const segments = idToken.split('.');
  if (segments.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = segments;
  let header: { alg?: string; kid?: string };
  let payload: {
    iss?: string;
    aud?: string;
    exp?: number;
    iat?: number;
    sub?: string;
    email?: string;
    email_verified?: boolean;
  };
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || !header.kid) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (!payload.sub) return null;

  if (!cachedGoogleCerts || cachedGoogleCerts.expiresAt <= Date.now()) {
    const certRes = await fetch(
      'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
    );
    if (!certRes.ok) return null;
    const certs = (await certRes.json()) as Record<string, string>;
    cachedGoogleCerts = { certs, expiresAt: Date.now() + 60 * 60 * 1000 };
  }

  const cert = cachedGoogleCerts.certs[header.kid];
  if (!cert) return null;

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signatureValid = verifier.verify(cert, Buffer.from(sigB64, 'base64url'));
  if (!signatureValid) return null;

  return {
    email: (payload.email || '').toLowerCase(),
    emailVerified: Boolean(payload.email_verified),
  };
}

const DEFAULT_SERVER_SPEAKERS: ServerSpeaker[] = [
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

function deriveInitials(name: string): string {
  const cleaned = name
    .replace(/^(dr\.?|prof\.?|mr\.?|ms\.?|mrs\.?)\s+/i, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function sanitizeServerSpeakers(raw: unknown): ServerSpeaker[] {
  if (!Array.isArray(raw)) return [];
  const gradients = [
    'from-indigo-600 to-sky-500',
    'from-sky-500 to-indigo-600',
    'from-indigo-700 to-cyan-500',
    'from-blue-600 to-indigo-600',
    'from-violet-600 to-indigo-500',
  ];
  return raw.slice(0, 20).map((item, idx) => {
    const spk = (item || {}) as Record<string, unknown>;
    const name = typeof spk.name === 'string' && spk.name.trim() ? spk.name.trim().slice(0, 120) : 'Guest Speaker';
    return {
      id:
        typeof spk.id === 'string' && spk.id.trim()
          ? spk.id.trim().slice(0, 128)
          : `spk-${Date.now().toString(36)}-${idx}`,
      name,
      initials:
        typeof spk.initials === 'string' && spk.initials.trim()
          ? spk.initials.trim().slice(0, 6)
          : deriveInitials(name),
      role: typeof spk.role === 'string' ? spk.role.trim().slice(0, 160) : '',
      topic: typeof spk.topic === 'string' ? spk.topic.trim().slice(0, 160) : '',
      avatarGradient:
        typeof spk.avatarGradient === 'string' && spk.avatarGradient.trim()
          ? spk.avatarGradient.trim().slice(0, 80)
          : gradients[idx % gradients.length],
    };
  });
}

const registrations: ServerRegistration[] = [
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

const events: ServerEventRecord[] = [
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
    speakers: DEFAULT_SERVER_SPEAKERS,
  },
];

function validateRegistrationPayload(body: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if (typeof body.name !== 'string' || body.name.trim().length < 2) {
    errors.push('name is required (minimum 2 characters)');
  }
  if (typeof body.email !== 'string' || !EMAIL_REGEX.test(body.email.trim())) {
    errors.push('email must be a valid email address');
  }
  const phoneDigits = typeof body.phone === 'string' ? body.phone.replace(/\D/g, '') : '';
  if (!/^\d{10,13}$/.test(phoneDigits)) {
    errors.push('phone must contain 10 to 13 numeric digits');
  }
  if (typeof body.college !== 'string' || body.college.trim().length === 0) {
    errors.push('college is required');
  }
  if (typeof body.year !== 'string' || body.year.trim().length === 0) {
    errors.push('year is required');
  }
  if (typeof body.department !== 'string' || body.department.trim().length === 0) {
    errors.push('department is required');
  }
  if (!Array.isArray(body.events) || body.events.length === 0) {
    errors.push('events[] must include at least one event');
  }
  if (typeof body.tshirt !== 'string' || !['S', 'M', 'L', 'XL', 'XXL'].includes(body.tshirt)) {
    errors.push('tshirt must be one of S, M, L, XL, XXL');
  }
  if (typeof body.dietary !== 'string' || body.dietary.trim().length === 0) {
    errors.push('dietary preference is required');
  }
  return errors;
}

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // ==========================================
  // ADMIN AUTHENTICATION ENDPOINTS
  // ==========================================
  app.get('/api/admin/status', (_req, res) => {
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    const allowlist = getAllowedAdminEmails();
    res.json({
      passcodeConfigured: Boolean(envPasscode),
      hasClaimedPasscode: Boolean(claimedAdminHash),
      needsFirstRunSetup: !envPasscode && !claimedAdminHash,
      googleAdminConfigured: allowlist.length > 0 && Boolean(firebaseApiKey || firebaseProjectId),
    });
  });

  // First-run admin password setup (locked once claimed or when ADMIN_PASSCODE is configured)
  app.post('/api/admin/setup', (req, res) => {
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPasscode || claimedAdminHash) {
      res.status(403).json({
        error: 'Admin passcode is already configured. Please sign in instead.',
      });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 8) {
      res.status(400).json({
        error: 'Admin password must be at least 8 characters long.',
      });
      return;
    }

    claimedAdminHash = hashPasswordScrypt(password);
    const token = signAdminToken({ sub: 'admin-local', role: 'admin', method: 'passcode' });
    res.status(201).json({
      token,
      admin: { email: 'admin@college-events.local', method: 'passcode' },
    });
  });

  // Passcode login (supports named Email+Password admins AND Primary Admin / Master Passcode)
  app.post('/api/admin/login', (req, res) => {
    const emailInput =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) {
      res.status(400).json({ error: 'Password is required.' });
      return;
    }

    // 1. Check named passcode admin if email was provided
    if (emailInput) {
      const namedAdmin = addedAdmins.find(
        (a) => a.email === emailInput && a.authType === 'passcode'
      );
      if (namedAdmin && namedAdmin.passwordHash && namedAdmin.passwordSalt) {
        const attempt = hashPasswordScrypt(password, namedAdmin.passwordSalt);
        if (safeEqualStrings(attempt.hash, namedAdmin.passwordHash)) {
          const token = signAdminToken({
            sub: namedAdmin.email,
            role: 'admin',
            method: 'passcode',
          });
          res.json({
            token,
            admin: { email: namedAdmin.email, method: 'passcode' },
          });
          return;
        }
        res.status(401).json({ error: 'Invalid admin email or password.' });
        return;
      }

      // If email is NOT one of the primary allowlisted admin emails, reject
      if (!getAllowedAdminEmails().includes(emailInput)) {
        res.status(401).json({ error: 'Invalid admin email or password.' });
        return;
      }
    }

    // 2. Verify against master ADMIN_PASSCODE or claimed first-run passcode
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    const resolvedEmail = emailInput || getAllowedAdminEmails()[0] || 'admin@college-events.local';

    if (envPasscode) {
      if (!safeEqualStrings(password, envPasscode)) {
        res.status(401).json({ error: 'Invalid admin password.' });
        return;
      }
      const token = signAdminToken({ sub: resolvedEmail, role: 'admin', method: 'passcode' });
      res.json({
        token,
        admin: { email: resolvedEmail, method: 'passcode' },
      });
      return;
    }

    if (!claimedAdminHash) {
      res.status(400).json({ error: 'Admin password has not been claimed yet.' });
      return;
    }

    const attempt = hashPasswordScrypt(password, claimedAdminHash.salt);
    if (!safeEqualStrings(attempt.hash, claimedAdminHash.hash)) {
      res.status(401).json({ error: 'Invalid admin password.' });
      return;
    }

    const token = signAdminToken({ sub: resolvedEmail, role: 'admin', method: 'passcode' });
    res.json({
      token,
      admin: { email: resolvedEmail, method: 'passcode' },
    });
  });

  // Firebase Google ID token admin verification against ADMIN_EMAILS allowlist + added Google admins
  app.post('/api/admin/auth/google', async (req, res) => {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (!idToken) {
      res.status(400).json({ error: 'Firebase ID token is required.' });
      return;
    }

    try {
      let verifiedEmail = '';
      let emailVerified = false;

      if (firebaseApiKey) {
        const verifyRes = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
            firebaseApiKey
          )}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken }),
          }
        );

        if (verifyRes.ok) {
          const verifyData = (await verifyRes.json()) as {
            users?: Array<{ email?: string; emailVerified?: boolean }>;
          };
          const userRecord = verifyData.users?.[0];
          verifiedEmail = userRecord?.email?.toLowerCase() || '';
          emailVerified = Boolean(userRecord?.emailVerified);
        }
      }

      if (!verifiedEmail) {
        const certResult = await verifyFirebaseJwtWithGoogleCerts(idToken, firebaseProjectId);
        if (certResult) {
          verifiedEmail = certResult.email;
          emailVerified = certResult.emailVerified;
        }
      }

      if (!verifiedEmail) {
        res.status(401).json({ error: 'Unable to verify Google identity token.' });
        return;
      }

      if (!emailVerified) {
        res.status(403).json({ error: 'A verified Google email address is required.' });
        return;
      }

      const allowlist = getAllowedAdminEmails();
      const isAddedGoogleAdmin = addedAdmins.some(
        (a) => a.email === verifiedEmail && a.authType === 'google'
      );
      if (!allowlist.includes(verifiedEmail) && !isAddedGoogleAdmin) {
        res.status(403).json({
          error: `Access denied: ${verifiedEmail} is not authorized as an EventCMS administrator.`,
        });
        return;
      }

      const token = signAdminToken({
        sub: verifiedEmail,
        role: 'admin',
        method: 'google',
      });
      res.json({
        token,
        admin: { email: verifiedEmail, method: 'google' },
      });
    } catch {
      res.status(500).json({ error: 'Failed to verify admin Google account.' });
    }
  });

  app.get('/api/admin/session', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.json({
      authenticated: true,
      admin: {
        email: req.adminSession?.sub,
        method: req.adminSession?.method,
      },
    });
  });

  // ==========================================
  // PROTECTED ADMIN USER MANAGEMENT ROUTES
  // ==========================================
  app.get('/api/admin/users', requireAdmin, (_req, res) => {
    const primaryAdmins = getAllowedAdminEmails().map((email, idx) => ({
      id: `primary-${idx}`,
      name: 'Primary Owner Admin',
      email,
      authType: 'google' as const,
      isPrimary: true,
      addedBy: 'Environment Configuration',
      createdAt: '2025-09-01T00:00:00.000Z',
    }));

    const safeAdded = addedAdmins.map(({ passwordHash: _ph, passwordSalt: _ps, ...rest }) => rest);
    res.json({ admins: [...primaryAdmins, ...safeAdded] });
  });

  app.post('/api/admin/users', requireAdmin, (req: AuthenticatedRequest, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const authType = req.body?.authType === 'passcode' ? 'passcode' : 'google';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2) {
      res.status(400).json({ error: 'Admin full name is required (minimum 2 characters).' });
      return;
    }
    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({ error: 'Please enter a valid admin email address.' });
      return;
    }
    if (authType === 'passcode' && password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const primaryEmails = getAllowedAdminEmails();
    const alreadyExists =
      primaryEmails.includes(email) || addedAdmins.some((a) => a.email === email);
    if (alreadyExists) {
      res.status(409).json({ error: `An admin with email ${email} already exists.` });
      return;
    }

    const record: ServerAdminRecord = {
      id: `adm-${Date.now().toString(36)}`,
      name,
      email,
      authType,
      isPrimary: false,
      addedBy: req.adminSession?.sub || 'admin',
      createdAt: new Date().toISOString(),
    };

    if (authType === 'passcode') {
      const { salt, hash } = hashPasswordScrypt(password);
      record.passwordHash = hash;
      record.passwordSalt = salt;
    }

    addedAdmins.push(record);
    const { passwordHash: _ph, passwordSalt: _ps, ...safeRecord } = record;
    res.status(201).json({ admin: safeRecord });
  });

  app.delete('/api/admin/users/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const idx = addedAdmins.findIndex((a) => a.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Admin user not found or is a protected primary admin.' });
      return;
    }
    const target = addedAdmins[idx];
    if (req.adminSession?.sub?.toLowerCase() === target.email.toLowerCase()) {
      res.status(400).json({ error: 'You cannot remove your own active admin account.' });
      return;
    }
    addedAdmins.splice(idx, 1);
    res.json({ removedId: id });
  });

  // ==========================================
  // PUBLIC REGISTRATION WEBHOOK ENDPOINT
  // ==========================================
  app.get('/api/webhook/event-register', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      code: 200,
      message: 'Registration webhook endpoint is active and listening',
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/webhook/event-register', async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;

    if (body._probe === true) {
      res.status(200).json({
        status: 'ok',
        code: 200,
        message: 'Registration webhook endpoint is active and listening',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (body._source === 'webhook-monitor') {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!verifyAdminToken(token)) {
        res.status(401).json({ error: 'Admin authentication required for Webhook Monitor.' });
        return;
      }
    }

    const validationErrors = validateRegistrationPayload(body);

    if (validationErrors.length > 0) {
      res.status(400).json({
        status: 'error',
        code: 400,
        node: 'Payload Validation → Error Path',
        message: 'Invalid registration payload',
        errors: validationErrors,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const source =
      body._source === 'webhook-monitor' ? 'webhook-monitor' : 'public-form';

    const requestedEventId =
      typeof body.eventId === 'string' ? body.eventId.trim() : '';
    const requestedEventName =
      typeof body.eventName === 'string' ? body.eventName.trim() : '';

    const matchedEvent =
      (requestedEventId ? events.find((evt) => evt.id === requestedEventId) : undefined) ||
      (requestedEventName
        ? events.find(
            (evt) => evt.name.toLowerCase() === requestedEventName.toLowerCase()
          )
        : undefined) ||
      events.find(
        (evt) =>
          !evt.manuallyExpired &&
          (!evt.autoExpire ||
            (evt.registeredCount < evt.maxAttendees &&
              new Date(`${evt.regCloseDate || evt.endDate}T23:59:59`).getTime() >= Date.now()))
      ) ||
      events[0];

    const resolvedEventId = requestedEventId || matchedEvent?.id || 'evt-general';
    const resolvedEventName = requestedEventName || matchedEvent?.name || 'College Summit Event';
    const normalizedEmail = String(body.email).trim().toLowerCase();

    if (source === 'public-form') {
      const existingDuplicate = registrations.find(
        (r) =>
          r.email.trim().toLowerCase() === normalizedEmail &&
          (r.eventId === resolvedEventId ||
            r.eventName.trim().toLowerCase() === resolvedEventName.trim().toLowerCase())
      );
      if (existingDuplicate) {
        res.status(409).json({
          status: 'error',
          code: 409,
          duplicate: true,
          message: `You are already registered for ${resolvedEventName} with ${normalizedEmail}.`,
          timestamp: new Date().toISOString(),
        });
        return;
      }
    }

    const newRecord: ServerRegistration = {
      id:
        typeof body.registrationId === 'string' && body.registrationId.trim()
          ? body.registrationId.trim().slice(0, 128)
          : `reg-${Date.now().toString(36)}`,
      eventId: resolvedEventId,
      eventName: resolvedEventName,
      name: String(body.name).trim(),
      email: normalizedEmail,
      phone: String(body.phone).trim().replace(/^[+=]+/, '').trim(),
      college: String(body.college).trim(),
      year: String(body.year).trim(),
      department: String(body.department).trim(),
      events: (body.events as string[]).map((e) => String(e)),
      tshirt: String(body.tshirt).trim(),
      dietary: String(body.dietary).trim(),
      requirements: typeof body.requirements === 'string' ? body.requirements.slice(0, 300) : '',
      referral: typeof body.referral === 'string' ? body.referral.trim() : '',
      timestamp:
        typeof body.timestamp === 'string' && body.timestamp
          ? body.timestamp
          : new Date().toISOString(),
      source,
      status: 'Confirmed',
      emailSent: false,
      sheetSynced: false,
    };

    let webhookForward:
      | { attempted: boolean; ok: boolean; status?: number; toolName?: string; error?: string }
      | undefined;
    const externalN8nUrl = savedCredentials.n8n.instanceUrl.trim();
    const n8nToken = savedCredentials.n8n.apiKey.trim();

    if (
      !externalN8nUrl ||
      externalN8nUrl.includes('college-events-organizer.vercel.app') ||
      externalN8nUrl.includes('your-n8n-instance.com')
    ) {
      res.status(502).json({
        status: 'error',
        code: 502,
        message:
          'n8n automation URL is not configured on the server. Set N8N_WEBHOOK_URL in Vercel environment variables.',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    try {
      const parsedExternal = new URL(externalN8nUrl);
      if (!['http:', 'https:'].includes(parsedExternal.protocol)) {
        res.status(502).json({
          status: 'error',
          code: 502,
          message: 'Configured N8N_WEBHOOK_URL must use http or https.',
          timestamp: new Date().toISOString(),
        });
        return;
      }

      if (parsedExternal.pathname.includes('/mcp-server/')) {
        webhookForward = await triggerN8nMcpEmail(externalN8nUrl, n8nToken, newRecord);
      } else {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        const webhookSecret = (process.env.N8N_WEBHOOK_SECRET || '').trim();
        if (webhookSecret) {
          headers['X-N8N-Webhook-Secret'] = webhookSecret;
        } else if (n8nToken) {
          headers.Authorization = `Bearer ${n8nToken}`;
        }
        const fwdRes = await fetch(externalN8nUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify(newRecord),
          signal: AbortSignal.timeout(15000),
        });
        const rawBody = await fwdRes.text().catch(() => '');
        let parsedBody: { status?: string; emailSent?: boolean; sheetSynced?: boolean; message?: string } | null = null;
        if (rawBody) {
          try {
            parsedBody = JSON.parse(rawBody) as {
              status?: string;
              emailSent?: boolean;
              sheetSynced?: boolean;
              message?: string;
            };
          } catch {
            parsedBody = null;
          }
        }
        const n8nConfirmed =
          fwdRes.ok &&
          parsedBody?.status !== 'error' &&
          parsedBody?.emailSent !== false &&
          parsedBody?.sheetSynced !== false;
        webhookForward = {
          attempted: true,
          ok: n8nConfirmed,
          status: fwdRes.status,
          ...(n8nConfirmed
            ? {}
            : {
                error:
                  parsedBody?.message ||
                  rawBody.slice(0, 200) ||
                  `n8n webhook responded with HTTP ${fwdRes.status}`,
              }),
        };
      }
    } catch (err: unknown) {
      webhookForward = {
        attempted: true,
        ok: false,
        error: err instanceof Error ? err.message : 'External n8n endpoint unreachable',
      };
    }

    if (!webhookForward?.ok) {
      res.status(502).json({
        status: 'error',
        code: 502,
        message:
          webhookForward?.error ||
          'n8n automation did not confirm the registration. Please try again.',
        webhookForward,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    newRecord.emailSent = true;
    newRecord.sheetSynced = true;

    registrations.unshift(newRecord);
    if (
      matchedEvent &&
      !matchedEvent.manuallyExpired &&
      matchedEvent.registeredCount < matchedEvent.maxAttendees
    ) {
      matchedEvent.registeredCount += 1;
    }

    res.status(200).json({
      status: 'success',
      code: 200,
      message: 'Registration confirmed',
      workflow: {
        webhook: 'ok',
        validation: 'passed',
        emailSent: newRecord.emailSent,
        registrationId: newRecord.id,
        eventId: newRecord.eventId,
        eventName: newRecord.eventName,
      },
      registrationId: newRecord.id,
      eventId: newRecord.eventId,
      eventName: newRecord.eventName,
      emailSent: newRecord.emailSent,
      ...(webhookForward ? { webhookForward } : {}),
      timestamp: newRecord.timestamp,
    });
  });

  // ==========================================
  // PUBLIC SANITIZED EVENT LISTING
  // ==========================================
  app.get('/api/public/events', (_req, res) => {
    const publicEvents = events.map(({ webhookUrl: _wh, ...safeEvent }) => ({
      ...safeEvent,
      webhookUrl: '',
    }));
    res.json({ events: publicEvents });
  });

  // ==========================================
  // PROTECTED ADMIN CMS ROUTES
  // ==========================================
  app.get('/api/registrations', requireAdmin, (_req, res) => {
    res.json({ registrations });
  });

  app.patch('/api/registrations/:id', requireAdmin, (req, res) => {
    const { id } = req.params;
    const target = registrations.find((r) => r.id === id);
    if (!target) {
      res.status(404).json({ error: 'Registration not found' });
      return;
    }
    if (typeof req.body?.emailSent === 'boolean') {
      target.emailSent = req.body.emailSent;
    }
    if (typeof req.body?.sheetSynced === 'boolean') {
      target.sheetSynced = req.body.sheetSynced;
    }
    res.json({ registration: target });
  });

  app.get('/api/events', requireAdmin, (_req, res) => {
    res.json({ events });
  });

  app.post('/api/events', requireAdmin, (req, res) => {
    const body = req.body || {};
    if (!body.name || !body.startDate || !body.endDate) {
      res.status(400).json({ error: 'name, startDate, and endDate are required' });
      return;
    }
    const created: ServerEventRecord = {
      id:
        typeof body.id === 'string' && body.id.trim()
          ? body.id.trim().slice(0, 128)
          : `evt-${Date.now().toString(36)}`,
      name: String(body.name).trim(),
      tagline:
        typeof body.tagline === 'string' && body.tagline.trim()
          ? body.tagline.trim().slice(0, 160)
          : 'Innovate · Connect · Inspire',
      venue:
        typeof body.venue === 'string' && body.venue.trim()
          ? body.venue.trim().slice(0, 160)
          : 'Main Auditorium, Block A',
      startDate: String(body.startDate),
      endDate: String(body.endDate),
      regOpenDate: String(body.regOpenDate || body.startDate),
      regCloseDate: String(body.regCloseDate || body.endDate),
      maxAttendees: Math.max(1, Number(body.maxAttendees) || 250),
      registeredCount: 0,
      registrationUrl: String(
        body.registrationUrl ||
          'https://college-events-organizer.vercel.app/#registration-section'
      ),
      webhookUrl: String(
        body.webhookUrl ||
          'https://college-events-organizer.vercel.app/api/webhook/event-register'
      ),
      autoExpire: Boolean(body.autoExpire),
      manuallyExpired: false,
      speakers: sanitizeServerSpeakers(body.speakers),
    };
    events.unshift(created);
    res.status(201).json({ event: created });
  });

  app.patch('/api/events/:id', requireAdmin, (req, res) => {
    const { id } = req.params;
    const event = events.find((e) => e.id === id);
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    if (typeof body.name === 'string' && body.name.trim()) {
      event.name = body.name.trim().slice(0, 160);
    }
    if (typeof body.tagline === 'string') {
      event.tagline = body.tagline.trim().slice(0, 160) || 'Innovate · Connect · Inspire';
    }
    if (typeof body.venue === 'string' && body.venue.trim()) {
      event.venue = body.venue.trim().slice(0, 160);
    }
    if (typeof body.startDate === 'string' && body.startDate) {
      event.startDate = body.startDate.slice(0, 10);
    }
    if (typeof body.endDate === 'string' && body.endDate) {
      event.endDate = body.endDate.slice(0, 10);
    }
    if (typeof body.regOpenDate === 'string' && body.regOpenDate) {
      event.regOpenDate = body.regOpenDate.slice(0, 10);
    }
    if (typeof body.regCloseDate === 'string' && body.regCloseDate) {
      event.regCloseDate = body.regCloseDate.slice(0, 10);
    }
    if (typeof body.maxAttendees === 'number' && Number.isFinite(body.maxAttendees)) {
      event.maxAttendees = Math.max(1, Math.trunc(body.maxAttendees));
    }
    if (typeof body.registrationUrl === 'string' && body.registrationUrl.trim()) {
      event.registrationUrl = body.registrationUrl.trim().slice(0, 500);
    }
    if (typeof body.webhookUrl === 'string' && body.webhookUrl.trim()) {
      event.webhookUrl = body.webhookUrl.trim().slice(0, 500);
    }
    if (typeof body.autoExpire === 'boolean') {
      event.autoExpire = body.autoExpire;
    }
    if (typeof body.manuallyExpired === 'boolean') {
      event.manuallyExpired = body.manuallyExpired;
    }
    if (Array.isArray(body.speakers)) {
      event.speakers = sanitizeServerSpeakers(body.speakers);
    }
    res.json({ event });
  });

  app.patch('/api/events/:id/expire', requireAdmin, (req, res) => {
    const { id } = req.params;
    const event = events.find((e) => e.id === id);
    if (!event) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    event.manuallyExpired = true;
    res.json({ event });
  });

  app.delete('/api/events/:id', requireAdmin, (req, res) => {
    const { id } = req.params;
    const idx = events.findIndex((e) => e.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Event not found' });
      return;
    }
    events.splice(idx, 1);
    res.json({ deletedId: id });
  });

  app.get('/api/admin/credentials', requireAdmin, (_req, res) => {
    res.json({
      n8n: {
        instanceUrl: savedCredentials.n8n.instanceUrl,
        webhookPath: savedCredentials.n8n.webhookPath,
        hasApiKey: Boolean(savedCredentials.n8n.apiKey),
      },
      slack: {
        channelId: savedCredentials.slack.channelId,
        hasBotToken: Boolean(savedCredentials.slack.botToken),
      },
      sheets: {
        serviceAccountEmail: savedCredentials.sheets.serviceAccountEmail,
        spreadsheetId: savedCredentials.sheets.spreadsheetId,
        hasPrivateKey: Boolean(savedCredentials.sheets.privateKey),
      },
    });
  });

  app.post('/api/admin/credentials', requireAdmin, (req, res) => {
    const type = typeof req.body?.type === 'string' ? req.body.type : '';
    const config = (req.body?.config || {}) as Record<string, unknown>;

    if (type === 'n8n') {
      savedCredentials.n8n = {
        instanceUrl:
          typeof config.instanceUrl === 'string'
            ? config.instanceUrl.trim()
            : savedCredentials.n8n.instanceUrl,
        apiKey:
          typeof config.apiKey === 'string' && config.apiKey.trim()
            ? config.apiKey.trim()
            : savedCredentials.n8n.apiKey,
        webhookPath:
          typeof config.webhookPath === 'string'
            ? config.webhookPath.trim()
            : savedCredentials.n8n.webhookPath,
      };
      res.json({ ok: true, message: 'n8n settings saved.' });
      return;
    }

    if (type === 'slack') {
      savedCredentials.slack = {
        botToken:
          typeof config.botToken === 'string' && config.botToken.trim()
            ? config.botToken.trim()
            : savedCredentials.slack.botToken,
        channelId:
          typeof config.channelId === 'string'
            ? config.channelId.trim()
            : savedCredentials.slack.channelId,
      };
      res.json({ ok: true, message: 'Slack settings saved.' });
      return;
    }

    if (type === 'sheets') {
      savedCredentials.sheets = {
        serviceAccountEmail:
          typeof config.serviceAccountEmail === 'string'
            ? config.serviceAccountEmail.trim()
            : savedCredentials.sheets.serviceAccountEmail,
        privateKey:
          typeof config.privateKey === 'string' && config.privateKey.trim()
            ? config.privateKey.trim()
            : savedCredentials.sheets.privateKey,
        spreadsheetId:
          typeof config.spreadsheetId === 'string'
            ? config.spreadsheetId.trim()
            : savedCredentials.sheets.spreadsheetId,
      };
      res.json({ ok: true, message: 'Service Account settings saved.' });
      return;
    }

    res.status(400).json({ ok: false, error: 'Unsupported credential type.' });
  });

  app.post('/api/admin/verify-connection', requireAdmin, async (req, res) => {
    const type = typeof req.body?.type === 'string' ? req.body.type : '';
    const config = (req.body?.config || {}) as Record<string, unknown>;

    if (type === 'n8n') {
      const instanceUrl =
        typeof config.instanceUrl === 'string' ? config.instanceUrl.trim() : '';
      const apiKey = typeof config.apiKey === 'string' ? config.apiKey.trim() : '';
      const webhookPath =
        typeof config.webhookPath === 'string' ? config.webhookPath.trim() : '';

      if (!instanceUrl) {
        res.json({ ok: false, error: 'n8n Instance URL is required.' });
        return;
      }

      let parsedUrl: URL;
      try {
        parsedUrl = new URL(instanceUrl);
      } catch {
        res.json({ ok: false, error: 'Invalid n8n Instance URL format.' });
        return;
      }

      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        res.json({ ok: false, error: 'URL must use http or https.' });
        return;
      }

      const host = parsedUrl.hostname.toLowerCase();
      const isPrivateHost =
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host === '0.0.0.0' ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        host.startsWith('169.254.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host);
      if (isPrivateHost) {
        res.json({
          ok: false,
          error: 'Private or loopback hostnames are not permitted for external probes.',
        });
        return;
      }

      // If pointing at the deployed app itself, verify the built-in webhook handler directly
      if (host === 'college-events-organizer.vercel.app') {
        res.json({
          ok: true,
          message: `Built-in webhook endpoint ${parsedUrl.origin}${
            webhookPath || '/api/webhook/event-register'
          } is active (no external n8n API key required).`,
        });
        return;
      }

      if (parsedUrl.pathname.includes('/mcp-server/')) {
        if (!apiKey) {
          res.json({
            ok: false,
            error: 'n8n MCP Bearer Access Token is required in the API Key / Access Token field.',
          });
          return;
        }
        try {
          const listed = await listN8nMcpTools(instanceUrl, apiKey);
          if (!listed.ok) {
            res.json({
              ok: false,
              error: listed.error || `n8n MCP server returned HTTP ${listed.status}.`,
            });
            return;
          }
          savedCredentials.n8n = {
            instanceUrl,
            apiKey,
            webhookPath: webhookPath || savedCredentials.n8n.webhookPath,
          };
          const toolNames = listed.tools.map((t) => t.name).join(', ') || 'none';
          res.json({
            ok: true,
            message: `Connected to n8n MCP server (${listed.tools.length} tool(s): ${toolNames}).`,
          });
        } catch (err: unknown) {
          res.json({
            ok: false,
            error:
              err instanceof Error
                ? `Unable to reach n8n MCP server: ${err.message}`
                : 'Unable to reach n8n MCP server.',
          });
        }
        return;
      }

      if (!apiKey) {
        res.json({
          ok: false,
          error: 'n8n API Key is required to authenticate against an external n8n instance.',
        });
        return;
      }

      try {
        const probeRes = await fetch(
          `${parsedUrl.origin}/api/v1/workflows?limit=1`,
          {
            headers: { 'X-N8N-API-KEY': apiKey },
            signal: AbortSignal.timeout(6000),
          }
        );
        if (!probeRes.ok) {
          res.json({
            ok: false,
            error: `External n8n instance responded with HTTP ${probeRes.status}. Check Instance URL and API key.`,
          });
          return;
        }
        res.json({
          ok: true,
          message: `Connected to external n8n at ${parsedUrl.origin} (HTTP ${probeRes.status}).`,
        });
      } catch {
        res.json({
          ok: false,
          error: `Could not reach external n8n instance at ${parsedUrl.origin}.`,
        });
      }
      return;
    }

    if (type === 'slack') {
      const botToken = typeof config.botToken === 'string' ? config.botToken.trim() : '';
      const channelId = typeof config.channelId === 'string' ? config.channelId.trim() : '';
      if (!botToken || !botToken.startsWith('xoxb-')) {
        res.json({
          ok: false,
          error: 'A valid Slack Bot Token starting with "xoxb-" is required.',
        });
        return;
      }
      if (!channelId) {
        res.json({ ok: false, error: 'Target Slack Channel is required.' });
        return;
      }
      try {
        const slackRes = await fetch('https://slack.com/api/auth.test', {
          method: 'POST',
          headers: { Authorization: `Bearer ${botToken}` },
          signal: AbortSignal.timeout(6000),
        });
        const slackJson = (await slackRes.json()) as { ok?: boolean; error?: string; team?: string };
        if (!slackJson.ok) {
          res.json({
            ok: false,
            error: `Slack auth failed: ${slackJson.error || 'invalid_auth'}`,
          });
          return;
        }
        res.json({
          ok: true,
          message: `Verified Slack workspace "${slackJson.team || 'Connected'}" for channel ${channelId}.`,
        });
      } catch {
        res.json({ ok: false, error: 'Unable to reach Slack API.' });
      }
      return;
    }

    if (type === 'smtp') {
      const host = typeof config.host === 'string' ? config.host.trim() : '';
      const port = Number(config.port);
      const username = typeof config.username === 'string' ? config.username.trim() : '';
      const password = typeof config.password === 'string' ? config.password.trim() : '';
      if (!host || !Number.isFinite(port) || port < 1 || port > 65535) {
        res.json({ ok: false, error: 'Valid SMTP host and port are required.' });
        return;
      }
      if (!username || !password) {
        res.json({
          ok: false,
          error: 'SMTP Username and App Password are required (or use n8n / Google Workspace Gmail OAuth).',
        });
        return;
      }
      res.json({
        ok: true,
        message: `SMTP settings validated for ${username}@${host}:${port}.`,
      });
      return;
    }

    if (type === 'sheets') {
      const email =
        typeof config.serviceAccountEmail === 'string'
          ? config.serviceAccountEmail.trim()
          : '';
      const privateKey =
        typeof config.privateKey === 'string' ? config.privateKey.trim() : '';
      if (!EMAIL_REGEX.test(email) || !email.endsWith('.gserviceaccount.com')) {
        res.json({
          ok: false,
          error: 'Valid Google Service Account email (*.gserviceaccount.com) is required.',
        });
        return;
      }
      if (!privateKey.includes('BEGIN PRIVATE KEY')) {
        res.json({
          ok: false,
          error: 'Valid PEM Private Key (-----BEGIN PRIVATE KEY-----) is required.',
        });
        return;
      }
      res.json({
        ok: true,
        message: `Service Account format verified for ${email}.`,
      });
      return;
    }

    res.json({ ok: false, error: 'Unsupported credential type.' });
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  // Always return JSON for unexpected Express errors
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const msg = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: msg });
  });

  return app;
}

const app = createApiApp();

export default function handler(req: Request, res: Response) {
  return app(req, res);
}
