import crypto from 'node:crypto';
import { buildIframeTag, parseIframeDefinition } from './catalogLogic.js';

/**
 * Validates a visitor's chosen display/chat username.
 * @param {string} raw
 */
export function validateUsername(raw) {
  const username = String(raw ?? '').trim();
  if (username.length < 2 || username.length > 20) {
    return { valid: false, error: 'Username must be between 2 and 20 characters.' };
  }
  if (!/^[A-Za-z0-9 _.-]+$/.test(username)) {
    return {
      valid: false,
      error: 'Username may only use letters, numbers, spaces, dots, underscores, or hyphens.',
    };
  }
  return { valid: true, username };
}

/**
 * Validates a global chat message.
 * @param {string} raw
 */
export function validateChatMessage(raw) {
  const text = String(raw ?? '').trim();
  if (!text) {
    return { valid: false, error: 'Message cannot be empty.' };
  }
  if (text.length > 400) {
    return { valid: false, error: 'Message must be 400 characters or fewer.' };
  }
  return { valid: true, text };
}

/**
 * Hashes a passcode with a random salt using scrypt.
 * @param {string} passcode
 */
export function hashPasscode(passcode) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hash: derived };
}

/**
 * Verifies a passcode against a stored scrypt { salt, hash } record.
 * @param {string} passcode
 * @param {{ salt: string, hash: string } | null | undefined} record
 */
export function verifyPasscodeHash(passcode, record) {
  if (!passcode || !record?.salt || !record?.hash) return false;
  try {
    const derived = crypto.scryptSync(passcode, record.salt, 64);
    const stored = Buffer.from(record.hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

/**
 * Constant-time check against a configured environment passcode.
 * @param {string} candidate
 * @param {string} expected
 */
export function verifyEnvPasscode(candidate, expected) {
  if (!candidate || !expected) return false;
  const a = crypto.createHash('sha256').update(String(candidate)).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Computes a deterministic SHA-256 binding hash for the requesting browser/device.
 * @param {string | null | undefined} deviceId
 * @param {string | null | undefined} userAgent
 * @returns {string | null}
 */
export function computeDeviceBinding(deviceId, userAgent) {
  const cleanId = String(deviceId ?? '').trim();
  if (cleanId.length < 8 || cleanId.length > 128) return null;
  const cleanUa = String(userAgent ?? '').trim().slice(0, 512);
  return crypto
    .createHash('sha256')
    .update(`${cleanId}|${cleanUa}`)
    .digest('hex');
}

/**
 * Signs an admin session Bearer token using HMAC-SHA256, optionally bound to a device hash.
 * @param {string | Buffer} secret
 * @param {number} [ttlMs]
 * @param {string | null} [deviceBinding]
 */
export function createSessionToken(secret, ttlMs = 1000 * 60 * 60 * 8, deviceBinding = null) {
  const body = {
    role: 'admin',
    exp: Date.now() + ttlMs,
    nonce: crypto.randomBytes(12).toString('hex'),
  };
  if (deviceBinding) {
    body.dbh = String(deviceBinding);
  }
  const payload = Buffer.from(JSON.stringify(body)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

/**
 * Extracts decoded payload metadata from a structurally valid session token without trusting it.
 * @param {string} token
 * @returns {{ nonce?: string, dbh?: string, exp?: number } | null}
 */
export function parseSessionPayload(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0]) return null;
  try {
    return JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

/**
 * Verifies an HMAC-SHA256 Bearer session token, including optional device binding and nonce revocation.
 * @param {string} token
 * @param {string | Buffer} secret
 * @param {string | null} [deviceBinding]
 * @param {Set<string> | null} [revokedNonces]
 */
export function verifySessionToken(token, secret, deviceBinding = null, revokedNonces = null) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  try {
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(payload)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (decoded?.role !== 'admin' || typeof decoded?.exp !== 'number') return false;
    if (decoded.exp <= Date.now()) return false;
    if (revokedNonces && decoded.nonce && revokedNonces.has(decoded.nonce)) return false;

    if (decoded.dbh) {
      if (!deviceBinding || typeof deviceBinding !== 'string') return false;
      const expectedDbh = Buffer.from(String(decoded.dbh));
      const actualDbh = Buffer.from(deviceBinding);
      if (expectedDbh.length !== actualDbh.length || !crypto.timingSafeEqual(expectedDbh, actualDbh)) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Validates game creation or update payloads on the server.
 * @param {{ title?: string, category?: string, iframeInput?: string, iframe?: string, description?: string, controls?: string, thumbnail?: string, featured?: boolean }} input
 * @param {string} [existingId]
 */
export function validateGameMutation(input, existingId) {
  const title = String(input?.title ?? '').trim();
  if (title.length < 2 || title.length > 60) {
    return { valid: false, error: 'Title must be between 2 and 60 characters.' };
  }

  const rawIframe = String(input?.iframeInput ?? input?.iframe ?? '').trim();
  const parsed = parseIframeDefinition(rawIframe, title);
  if (!parsed) {
    return {
      valid: false,
      error: 'Provide a valid https:// URL, /games/ path, or <iframe> tag.',
    };
  }

  const category = ['Arcade', 'Puzzle', 'Action'].includes(input?.category)
    ? input.category
    : 'Arcade';

  const slugBase = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const id = existingId || `${slugBase || 'game'}-${Date.now().toString(36)}`;

  const description = String(input?.description ?? '').trim().slice(0, 220);
  const controls = String(input?.controls ?? '').trim().slice(0, 100);
  const thumbnail = String(input?.thumbnail ?? '').trim();

  return {
    valid: true,
    entry: {
      id,
      title,
      category,
      description:
        description || 'Unblocked browser game stored in the SAS catalog.',
      controls: controls || 'Keyboard or Mouse inside game frame',
      thumbnail: thumbnail || 'svg:custom-arcade',
      featured: Boolean(input?.featured),
      iframe: buildIframeTag(parsed.src, title),
    },
  };
}

/**
 * Normalizes a username to a canonical case-insensitive key for block checks.
 * @param {string | null | undefined} raw
 * @returns {string}
 */
export function normalizeUsernameKey(raw) {
  return String(raw ?? '').trim().toLowerCase();
}

/**
 * Checks whether a username is present in the admin blocked list.
 * @param {string | null | undefined} username
 * @param {{ chatLocked?: boolean, blockedUsers?: Array<{ username?: string, key?: string } | string> } | null | undefined} moderationState
 * @returns {boolean}
 */
export function isUserBlocked(username, moderationState) {
  const key = normalizeUsernameKey(username);
  if (!key) return false;
  const list = Array.isArray(moderationState?.blockedUsers) ? moderationState.blockedUsers : [];
  return list.some((entry) => {
    const entryKey = typeof entry === 'string' ? normalizeUsernameKey(entry) : normalizeUsernameKey(entry?.key || entry?.username);
    return entryKey === key;
  });
}

/**
 * Evaluates whether a connected user may send a Global Chat message.
 * @param {{ username: string | null | undefined, moderationState: { chatLocked?: boolean, blockedUsers?: Array<any> } | null | undefined }} params
 * @returns {{ allowed: boolean, error?: string }}
 */
export function canUserSendChat({ username, moderationState }) {
  if (!normalizeUsernameKey(username)) {
    return { allowed: false, error: 'Choose a username first.' };
  }
  if (moderationState?.chatLocked) {
    return { allowed: false, error: 'Global Chat is currently paused by an admin.' };
  }
  if (isUserBlocked(username, moderationState)) {
    return { allowed: false, error: 'You are blocked from sending messages in Global Chat.' };
  }
  return { allowed: true };
}

