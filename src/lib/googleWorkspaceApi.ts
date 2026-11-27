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
