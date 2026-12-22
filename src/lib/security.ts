/**
 * Security utilities: SHA-256 hashing and safe Firestore document ID builder.
 */

export async function sha256Hex(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

export async function emailInviteKey(email: string): Promise<string> {
  return sha256Hex(email.trim().toLowerCase());
}

export function isSafeHttpUrl(url: string): boolean {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function makeSafeDocId(prefix: string, rawKey?: string): string {
  const base = rawKey
    ? rawKey.replace(/[^a-zA-Z0-9_-]/g, '_')
    : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const cleaned = `${prefix}_${base}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned.slice(0, 120);
}

export const ALLOWED_DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
] as const;

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_CSV_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_CSV_ROWS = 2000;

export function createIdempotencyKey(prefix: string): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return makeSafeDocId(prefix, token);
}

/**
 * Prevents raw JSON error payloads, authInfo objects, internal Firestore paths,
 * or stack traces from leaking into user-facing toast notifications.
 */
export function sanitizeErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const raw = err.message || '';
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (typeof parsed?.error === 'string') {
      if (parsed.error.toLowerCase().includes('permission') || parsed.error.toLowerCase().includes('insufficient')) {
        return 'Permission denied. Your role does not have access to this action.';
      }
      if (parsed.error.toLowerCase().includes('quota')) {
        return 'Database daily quota exceeded. Please try again later.';
      }
      return fallback;
    }
  } catch {
    // Plain error message — continue sanitizing
  }
  if (/stack|\n\s*at\s+/i.test(raw)) return fallback;
  if (/missing or insufficient permissions/i.test(raw)) {
    return 'Permission denied. Your role does not have access to this action.';
  }
  if (/SQLSTATE|PG::|relation ".*" does not exist/i.test(raw)) {
    return fallback;
  }
  return raw.slice(0, 220) || fallback;
}

export const GENERIC_INVALID_CREDENTIALS = 'Invalid credentials';

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidUsername(username: string): boolean {
  return /^[a-z0-9_]{3,32}$/.test(normalizeUsername(username));
}

/**
 * Normalizes phone numbers to canonical E.164 format.
 * Supports Pakistani local formats (e.g., 0300-1234567 -> +923001234567, 923001234567 -> +923001234567)
 * as well as international E.164 inputs (+XXXXXXXXXXX).
 */
export function normalizePhoneE164(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return null;

  let candidate = cleaned;
  if (candidate.startsWith('00')) {
    candidate = `+${candidate.slice(2)}`;
  } else if (/^03\d{9}$/.test(candidate)) {
    candidate = `+92${candidate.slice(1)}`;
  } else if (/^923\d{9}$/.test(candidate)) {
    candidate = `+${candidate}`;
  } else if (/^3\d{9}$/.test(candidate)) {
    candidate = `+92${candidate}`;
  } else if (!candidate.startsWith('+') && /^\d{10,15}$/.test(candidate)) {
    candidate = `+${candidate}`;
  }

  return /^\+[1-9]\d{9,14}$/.test(candidate) ? candidate : null;
}

/**
 * Builds a Firestore-safe document ID matching ^[a-zA-Z0-9_\-]+$ for auth_identifiers.
 * Separates namespaces so a numeric username can never collide with a phone number.
 */
export function identifierDocId(
  type: 'username' | 'phone',
  normalized: string,
): string {
  if (type === 'username') {
    const clean = normalizeUsername(normalized).replace(/[^a-z0-9_]/g, '');
    return `user_${clean}`.slice(0, 120);
  }
  const digits = normalized.replace(/[^0-9]/g, '');
  return `phone_${digits}`.slice(0, 120);
}

export function looksLikePhone(raw: string): boolean {
  const stripped = raw.trim().replace(/[\s\-().]/g, '');
  return /^\+?\d{7,16}$/.test(stripped);
}
