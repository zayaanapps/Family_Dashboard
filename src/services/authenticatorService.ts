import {
  getActiveUserEmail,
  readUserScopedItem,
  writeUserScopedItem,
} from '../utils/userStorage';

export type TotpAlgorithm = 'SHA-1' | 'SHA-256' | 'SHA-512';
export type TotpDigits = 6 | 8;

export interface AuthenticatorEntry {
  id: string;
  issuer: string;
  accountName: string;
  secret: string; // Uppercase Base32, no spaces
  algorithm: TotpAlgorithm;
  digits: TotpDigits;
  period: number; // Seconds (default 30)
  color: string;
  showSetupKey?: boolean;
  createdAtIso: string;
  updatedAtIso: string;
}

export const AUTHENTICATOR_COLORS = [
  '#007a55', // Emerald (app accent)
  '#2563eb', // Blue
  '#7c3aed', // Violet
  '#d97706', // Amber
  '#dc2626', // Red
  '#0891b2', // Cyan
  '#4f46e5', // Indigo
  '#475569', // Slate
] as const;

const STORAGE_KEY = 'family_authenticator_accounts_v1';
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function normalizeBase32Secret(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/g, '');
}

export function isValidBase32Secret(raw: string): boolean {
  const clean = normalizeBase32Secret(raw);
  if (clean.length < 8) return false;
  for (let i = 0; i < clean.length; i++) {
    if (BASE32_ALPHABET.indexOf(clean[i]) === -1) return false;
  }
  return true;
}

export function decodeBase32(raw: string): Uint8Array {
  const clean = normalizeBase32Secret(raw);
  if (!clean) {
    throw new Error('Secret key is empty.');
  }
  let bits = 0;
  let value = 0;
  const out: number[] = [];

  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) {
      throw new Error('Secret key must be valid Base32 (letters A–Z and digits 2–7).');
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

function normalizeAlgorithm(raw?: string | null): TotpAlgorithm {
  const upper = (raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (upper === 'SHA256') return 'SHA-256';
  if (upper === 'SHA512') return 'SHA-512';
  return 'SHA-1';
}

function normalizeDigits(raw?: string | number | null): TotpDigits {
  const num = typeof raw === 'number' ? raw : Number.parseInt(String(raw || '6'), 10);
  return num === 8 ? 8 : 6;
}

function normalizePeriod(raw?: string | number | null): number {
  const num = typeof raw === 'number' ? raw : Number.parseInt(String(raw || '30'), 10);
  if (!Number.isFinite(num) || num < 10 || num > 300) return 30;
  return Math.trunc(num);
}

export function pickAuthenticatorColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AUTHENTICATOR_COLORS[Math.abs(hash) % AUTHENTICATOR_COLORS.length];
}

export function parseOtpAuthUri(rawUri: string): {
  issuer: string;
  accountName: string;
  secret: string;
  algorithm: TotpAlgorithm;
  digits: TotpDigits;
  period: number;
} {
  const trimmed = rawUri.trim();
  if (!trimmed.toLowerCase().startsWith('otpauth://totp/')) {
    throw new Error('Paste a valid otpauth://totp/... URI.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid otpauth:// URI format.');
  }

  const secret = normalizeBase32Secret(parsed.searchParams.get('secret') || '');
  if (!isValidBase32Secret(secret)) {
    throw new Error('The otpauth:// URI does not contain a valid Base32 secret.');
  }

  const rawLabel = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  let labelIssuer = '';
  let accountName = rawLabel.trim();
  const colonIdx = rawLabel.indexOf(':');
  if (colonIdx !== -1) {
    labelIssuer = rawLabel.slice(0, colonIdx).trim();
    accountName = rawLabel.slice(colonIdx + 1).trim();
  }

  const paramIssuer = (parsed.searchParams.get('issuer') || '').trim();
  const issuer = paramIssuer || labelIssuer || accountName || 'Account';

  return {
    issuer,
    accountName: accountName || issuer,
    secret,
    algorithm: normalizeAlgorithm(parsed.searchParams.get('algorithm')),
    digits: normalizeDigits(parsed.searchParams.get('digits')),
    period: normalizePeriod(parsed.searchParams.get('period')),
  };
}

export function buildOtpAuthUri(entry: AuthenticatorEntry): string {
  const label =
    entry.issuer && entry.accountName
      ? `${encodeURIComponent(entry.issuer)}:${encodeURIComponent(entry.accountName)}`
      : encodeURIComponent(entry.issuer || entry.accountName || 'Account');
  const params = new URLSearchParams({
    secret: entry.secret,
    issuer: entry.issuer || entry.accountName || 'Account',
    algorithm: entry.algorithm.replace('-', ''),
    digits: String(entry.digits),
    period: String(entry.period),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export async function generateTotpCode(
  entry: Pick<AuthenticatorEntry, 'secret' | 'algorithm' | 'digits' | 'period'>,
  nowMs = Date.now(),
): Promise<string> {
  const keyBytes = decodeBase32(entry.secret);
  const period = normalizePeriod(entry.period);
  const digits = normalizeDigits(entry.digits);
  const counter = Math.floor(nowMs / 1000 / period);

  // Encode 64-bit big-endian counter into 8 bytes
  const counterBuf = new ArrayBuffer(8);
  const view = new DataView(counterBuf);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  view.setUint32(0, high, false);
  view.setUint32(4, low, false);

  const keyCopy = new ArrayBuffer(keyBytes.byteLength);
  new Uint8Array(keyCopy).set(keyBytes);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyCopy,
    {name: 'HMAC', hash: {name: entry.algorithm}},
    false,
    ['sign'],
  );

  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, counterBuf));
  const offset = signature[signature.length - 1] & 0x0f;
  const binary =
    ((signature[offset] & 0x7f) << 24) |
    ((signature[offset + 1] & 0xff) << 16) |
    ((signature[offset + 2] & 0xff) << 8) |
    (signature[offset + 3] & 0xff);

  const mod = 10 ** digits;
  return String(binary % mod).padStart(digits, '0');
}

export function getTotpTimeStep(period: number, nowMs = Date.now()): number {
  return Math.floor(nowMs / 1000 / normalizePeriod(period));
}

export function getTotpRemainingMs(period: number, nowMs = Date.now()): number {
  const periodMs = normalizePeriod(period) * 1000;
  return periodMs - (nowMs % periodMs);
}

export function formatTotpCode(code: string): string {
  if (!code) return '--- ---';
  if (code.length === 8) {
    return `${code.slice(0, 4)} ${code.slice(4)}`;
  }
  if (code.length === 6) {
    return `${code.slice(0, 3)} ${code.slice(3)}`;
  }
  return code;
}

export function formatSetupKey(secret: string): string {
  const clean = normalizeBase32Secret(secret);
  if (!clean) return '';
  return clean.replace(/(.{4})/g, '$1 ').trim();
}

function normalizeEntry(raw: Partial<AuthenticatorEntry>): AuthenticatorEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const secret = typeof raw.secret === 'string' ? normalizeBase32Secret(raw.secret) : '';
  if (!isValidBase32Secret(secret)) return null;
  const issuer = typeof raw.issuer === 'string' ? raw.issuer.trim() : '';
  const accountName = typeof raw.accountName === 'string' ? raw.accountName.trim() : '';
  if (!issuer && !accountName) return null;
  const color =
    typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color)
      ? raw.color
      : pickAuthenticatorColor(issuer || accountName);
  const nowIso = new Date().toISOString();

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim()
        : `totp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    issuer: issuer || accountName,
    accountName: accountName || issuer,
    secret,
    algorithm: normalizeAlgorithm(raw.algorithm),
    digits: normalizeDigits(raw.digits),
    period: normalizePeriod(raw.period),
    color,
    showSetupKey: Boolean(raw.showSetupKey),
    createdAtIso: typeof raw.createdAtIso === 'string' && raw.createdAtIso ? raw.createdAtIso : nowIso,
    updatedAtIso: typeof raw.updatedAtIso === 'string' && raw.updatedAtIso ? raw.updatedAtIso : nowIso,
  };
}

export function loadAuthenticatorEntries(userEmail?: string | null): AuthenticatorEntry[] {
  try {
    const scope = userEmail !== undefined ? userEmail : getActiveUserEmail();
    const raw = readUserScopedItem(STORAGE_KEY, undefined, scope);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => normalizeEntry(item as Partial<AuthenticatorEntry>))
      .filter((item): item is AuthenticatorEntry => item !== null);
  } catch {
    return [];
  }
}

export function saveAuthenticatorEntries(
  entries: AuthenticatorEntry[],
  userEmail?: string | null,
): void {
  try {
    const scope = userEmail !== undefined ? userEmail : getActiveUserEmail();
    writeUserScopedItem(STORAGE_KEY, JSON.stringify(entries), scope);
  } catch {
    // Ignore storage quota errors.
  }
}
