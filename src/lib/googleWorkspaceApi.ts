import { StoredRegistration } from '../types/event';

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  sheets: Array<{
    sheetId: number;
    title: string;
  }>;
}

const SHEET_HEADER_ROW = [
  'Timestamp',
  'Event Name',
  'Full Name',
  'Email',
  'Phone',
  'College',
  'Year',
  'Department',
  'Tracks',
  'T-Shirt Size',
  'Dietary Preference',
  'Special Requirements',
  'Referral Code',
];

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) {
    return match[1];
  }
  return trimmed;
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  rawIdOrUrl: string
): Promise<SpreadsheetMetadata> {
  const spreadsheetId = extractSpreadsheetId(rawIdOrUrl);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,properties.title,sheets.properties`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message || `Failed to load spreadsheet metadata (${res.status})`
    );
  }

  const data = await res.json();
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Untitled Spreadsheet',
    sheets: (data.sheets || []).map(
      (s: { properties?: { sheetId?: number; title?: string } }) => ({
        sheetId: s.properties?.sheetId ?? 0,
        title: s.properties?.title || 'Sheet1',
      })
    ),
  };
}

export async function createRegistrationSpreadsheet(
  accessToken: string,
  title = 'College Event Registrations'
): Promise<SpreadsheetMetadata> {
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title },
      sheets: [{ properties: { title: 'Registrations' } }],
    }),
  });

  if (!createRes.ok) {
    const errBody = await createRes.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message || `Failed to create spreadsheet (${createRes.status})`
    );
  }

  const created = await createRes.json();
  const spreadsheetId = created.spreadsheetId as string;
  const firstSheetTitle = created.sheets?.[0]?.properties?.title || 'Registrations';

  const headerRange = `${firstSheetTitle}!A1:M1`;
  const updateRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(headerRange)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        values: [SHEET_HEADER_ROW],
      }),
    }
  );

  if (!updateRes.ok) {
    const errBody = await updateRes.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message ||
        `Spreadsheet created, but failed to write headers (${updateRes.status})`
    );
  }

  return {
    spreadsheetId,
    title: created.properties?.title || title,
    sheets: (created.sheets || []).map(
      (s: { properties?: { sheetId?: number; title?: string } }) => ({
        sheetId: s.properties?.sheetId ?? 0,
        title: s.properties?.title || firstSheetTitle,
      })
    ),
  };
}

export async function readSheetRows(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string
): Promise<string[][]> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const range = `${sheetTitle}!A1:M100`;
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      cleanId
    )}/values/${encodeURIComponent(range)}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.error?.message || `Failed to read sheet (${res.status})`);
  }

  const data = await res.json();
  return (data.values as string[][]) || [];
}

export async function appendRegistrationRows(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  registrations: StoredRegistration[]
): Promise<{ updatedRows: number }> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const range = `${sheetTitle}!A:M`;
  const values = registrations.map((r) => [
    r.timestamp,
    r.eventName || '—',
    r.name,
    r.email,
    r.phone,
    r.college,
    r.year,
    r.department,
    r.events.join(', '),
    r.tshirt,
    r.dietary,
    r.requirements || '—',
    r.referral || '—',
  ]);

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      cleanId
    )}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values }),
    }
  );

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.error?.message || `Failed to append rows (${res.status})`);
  }

  const data = await res.json();
  return {
    updatedRows: data.updates?.updatedRows ?? registrations.length,
  };
}

function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendConfirmationEmailViaGmail(
  accessToken: string,
  registration: StoredRegistration,
  eventDetails?: { name: string; dateRange: string; venue?: string }
): Promise<{ id: string }> {
  const eventName =
    eventDetails?.name || registration.eventName || 'College Summit Event';
  const eventDateRange = eventDetails?.dateRange || 'Upcoming Schedule';
  const eventVenue = eventDetails?.venue || 'Main Auditorium, Block A';
  const subject = `Confirmation: ${eventName}`;
  const safeEventName = escapeHtml(eventName);
  const safeDateRange = escapeHtml(eventDateRange);
  const safeVenue = escapeHtml(eventVenue);
  const safeName = escapeHtml(registration.name);
  const safeCollege = escapeHtml(registration.college);
  const safeYear = escapeHtml(registration.year);
  const safeDepartment = escapeHtml(registration.department);
  const safeTracks = escapeHtml(registration.events.join(', '));
  const safeTshirt = escapeHtml(registration.tshirt);

  const htmlBody = `
    <div style="font-family: Inter, Arial, sans-serif; color: #0f172a; max-width: 600px; margin: 0 auto; padding: 24px;">
      <div style="background: linear-gradient(135deg, #4f46e5, #0ea5e9); padding: 24px; border-radius: 12px; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px;">${safeEventName}</h1>
        <p style="margin: 8px 0 0; opacity: 0.9;">${safeDateRange} · ${safeVenue}</p>
      </div>
      <div style="padding: 24px 0;">
        <p style="font-size: 16px;">Hi ${safeName},</p>
        <p style="font-size: 15px; line-height: 1.6;">
          Your registration for <strong>${safeEventName}</strong> is confirmed! Below is a summary of your pass details:
        </p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px;">
          <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Enrolled Event</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${safeEventName}</td></tr>
          <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">College</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${safeCollege}</td></tr>
          <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Year &amp; Dept</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${safeYear} · ${safeDepartment}</td></tr>
          <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Tracks Selected</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${safeTracks}</td></tr>
          <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">T-Shirt Size</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${safeTshirt}</td></tr>
        </table>
        <p style="font-size: 14px; color: #475569;">We look forward to seeing you at ${safeVenue}.</p>
      </div>
    </div>
  `.trim();

  const rawEmail = [
    `To: ${registration.email}`,
    `Subject: =?UTF-8?B?${btoa(unescape(encodeURIComponent(subject)))}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset="UTF-8"',
    '',
    htmlBody,
  ].join('\r\n');

  const raw = encodeBase64UrlUtf8(rawEmail);

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.error?.message || `Gmail send failed (${res.status})`);
  }

  const data = await res.json();
  return { id: data.id };
}
