import crypto from 'crypto';
import fs from 'fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ServerRegistration {
  id: string;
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

interface ServerEventRecord {
  id: string;
  name: string;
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

const addedAdmins: ServerAdminRecord[] = [];

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

// Session signing key from env or ephemeral per-process 32-byte random fallback
const SESSION_SIGNING_KEY = process.env.SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.SESSION_SECRET).digest()
  : crypto.randomBytes(32);

// Read Firebase web apiKey for server-side Firebase ID token verification
let firebaseApiKey = (process.env.FIREBASE_API_KEY || '').trim();
if (!firebaseApiKey) {
  const fbConfigCandidates = [
    path.resolve(__dirname, 'firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(__dirname, '..', 'firebase-applet-config.json'),
  ];
  for (const fbConfigPath of fbConfigCandidates) {
    try {
      if (fs.existsSync(fbConfigPath)) {
        const parsed = JSON.parse(fs.readFileSync(fbConfigPath, 'utf-8'));
        if (typeof parsed.apiKey === 'string' && parsed.apiKey) {
          firebaseApiKey = parsed.apiKey;
          break;
        }
      }
    } catch {
      // Try next candidate path
    }
  }
}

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

const registrations: ServerRegistration[] = [
  {
    id: 'reg-1001',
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
    id: 'evt-techfest-2025',
    name: 'TechFest 2025 — Annual Technology Summit',
    startDate: '2025-11-15',
    endDate: '2025-11-17',
    regOpenDate: '2025-09-15',
    regCloseDate: '2025-11-14',
    maxAttendees: 500,
    registeredCount: 342,
    registrationUrl: 'https://college-events-organizer.vercel.app/#registration-section',
    webhookUrl: 'https://college-events-organizer.vercel.app/api/webhook/event-register',
    autoExpire: true,
    manuallyExpired: false,
  },
  {
    id: 'evt-ai-sprint-2025',
    name: 'Winter AI Builders Sprint',
    startDate: '2026-12-10',
    endDate: '2026-12-12',
    regOpenDate: '2026-11-01',
    regCloseDate: '2026-12-08',
    maxAttendees: 200,
    registeredCount: 148,
    registrationUrl: 'https://college-events-organizer.vercel.app/#ai-sprint',
    webhookUrl: 'https://college-events-organizer.vercel.app/api/webhook/ai-sprint-register',
    autoExpire: true,
    manuallyExpired: false,
  },
  {
    id: 'evt-robotics-bootcamp',
    name: 'Autonomous Robotics Bootcamp',
    startDate: '2025-08-20',
    endDate: '2025-08-21',
    regOpenDate: '2025-07-01',
    regCloseDate: '2025-08-15',
    maxAttendees: 120,
    registeredCount: 120,
    registrationUrl: 'https://college-events-organizer.vercel.app/#robotics-bootcamp',
    webhookUrl: 'https://college-events-organizer.vercel.app/api/webhook/robotics-register',
    autoExpire: true,
    manuallyExpired: true,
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

export function createApp(): express.Express {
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
      googleAdminConfigured: allowlist.length > 0 && Boolean(firebaseApiKey),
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
      admin: { email: 'admin@techfest.local', method: 'passcode' },
    });
  });

  // Passcode login (supports both named Email+Password admins and master passcode)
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
      res.status(401).json({ error: 'Invalid admin email or password.' });
      return;
    }

    // 2. Otherwise verify against master ADMIN_PASSCODE or claimed first-run passcode
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPasscode) {
      if (!safeEqualStrings(password, envPasscode)) {
        res.status(401).json({ error: 'Invalid admin password.' });
        return;
      }
      const token = signAdminToken({ sub: 'admin-env', role: 'admin', method: 'passcode' });
      res.json({
        token,
        admin: { email: 'admin@techfest.local', method: 'passcode' },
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

    const token = signAdminToken({ sub: 'admin-local', role: 'admin', method: 'passcode' });
    res.json({
      token,
      admin: { email: 'admin@techfest.local', method: 'passcode' },
    });
  });

  // Firebase Google ID token admin verification against ADMIN_EMAILS allowlist + added Google admins
  app.post('/api/admin/auth/google', async (req, res) => {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (!idToken) {
      res.status(400).json({ error: 'Firebase ID token is required.' });
      return;
    }
    if (!firebaseApiKey) {
      res.status(500).json({ error: 'Firebase verification is not configured on the server.' });
      return;
    }

    try {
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

      if (!verifyRes.ok) {
        res.status(401).json({ error: 'Unable to verify Google identity token.' });
        return;
      }

      const verifyData = (await verifyRes.json()) as {
        users?: Array<{ email?: string; emailVerified?: boolean; localId?: string }>;
      };
      const userRecord = verifyData.users?.[0];
      const verifiedEmail = userRecord?.email?.toLowerCase() || '';

      if (!verifiedEmail || !userRecord?.emailVerified) {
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
  app.post('/api/webhook/event-register', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;

    // Webhook Monitor simulation requires admin auth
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

    const newRecord: ServerRegistration = {
      id: `reg-${Date.now().toString(36)}`,
      name: String(body.name).trim(),
      email: String(body.email).trim(),
      phone: String(body.phone).trim(),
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

    registrations.unshift(newRecord);
    if (events[0]) {
      events[0].registeredCount += 1;
    }

    // Do not expose internal registration list publicly; return confirmation summary
    res.status(200).json({
      status: 'success',
      code: 200,
      message: 'Registration confirmed',
      workflow: {
        webhook: 'ok',
        validation: 'passed',
        registrationId: newRecord.id,
      },
      registrationId: newRecord.id,
      timestamp: newRecord.timestamp,
    });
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
      id: `evt-${Date.now().toString(36)}`,
      name: String(body.name).trim(),
      startDate: String(body.startDate),
      endDate: String(body.endDate),
      regOpenDate: String(body.regOpenDate || body.startDate),
      regCloseDate: String(body.regCloseDate || body.startDate),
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
    };
    events.unshift(created);
    res.status(201).json({ event: created });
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

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  return app;
}

const app = createApp();
export default app;

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vitePkg = 'vite';
    const { createServer: createViteServer } = await import(vitePkg);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer();
}
