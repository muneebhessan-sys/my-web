'use strict';

const { promisify } = require('node:util');
const {
  createHash,
  createHmac,
  randomBytes,
  scrypt: scryptCallback,
  timingSafeEqual
} = require('node:crypto');

const scrypt = promisify(scryptCallback);
const SCRYPT_OPTIONS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const HASH_BYTES = 64;

function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function isValidEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 1024) {
    throw new Error('Password must be between 12 and 1024 characters.');
  }
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, HASH_BYTES, SCRYPT_OPTIONS);
  return `scrypt$${SCRYPT_OPTIONS.N}$${SCRYPT_OPTIONS.r}$${SCRYPT_OPTIONS.p}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

async function verifyPassword(password, encodedHash) {
  if (typeof password !== 'string' || typeof encodedHash !== 'string') return false;
  const [algorithm, nText, rText, pText, saltText, digestText, extra] = encodedHash.split('$');
  if (algorithm !== 'scrypt' || !nText || !rText || !pText || !saltText || !digestText || extra !== undefined) return false;
  const N = Number(nText);
  const r = Number(rText);
  const p = Number(pText);
  if (N !== SCRYPT_OPTIONS.N || r !== SCRYPT_OPTIONS.r || p !== SCRYPT_OPTIONS.p) return false;

  try {
    const salt = Buffer.from(saltText, 'base64url');
    const expected = Buffer.from(digestText, 'base64url');
    if (salt.length !== 16 || expected.length !== HASH_BYTES) return false;
    const actual = await scrypt(password, salt, HASH_BYTES, SCRYPT_OPTIONS);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

async function provisionOwner(database, emailInput, password, now = new Date().toISOString()) {
  const email = normalizeEmail(emailInput);
  if (!isValidEmail(email)) throw new Error('A valid owner email is required.');
  const passwordHash = await hashPassword(password);

  database.exec('BEGIN IMMEDIATE');
  try {
    if (database.prepare('SELECT 1 FROM owners LIMIT 1').get()) {
      const error = new Error('An owner account already exists; provisioning will not replace it.');
      error.code = 'OWNER_ALREADY_PROVISIONED';
      throw error;
    }
    database.prepare(`
      INSERT INTO owners (id, email, password_hash, created_at, updated_at)
      VALUES (1, ?, ?, ?, ?)
    `).run(email, passwordHash, now, now);
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function createCsrfToken(sessionToken, sessionSecret) {
  return createHmac('sha256', sessionSecret).update(`csrf:${sessionToken}`).digest('base64url');
}

function safeEqualText(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string') return false;
  const actualBytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

function readCookie(request, name) {
  const cookieHeader = request.headers.cookie || '';
  for (const pair of cookieHeader.split(';')) {
    const separator = pair.indexOf('=');
    if (separator < 0) continue;
    if (pair.slice(0, separator).trim() === name) return pair.slice(separator + 1).trim();
  }
  return '';
}

function findSession(database, request, nowSeconds) {
  const token = readCookie(request, 'ams_session');
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const session = database.prepare(`
    SELECT s.session_hash, s.owner_id, o.email
    FROM sessions s
    JOIN owners o ON o.id = s.owner_id
    WHERE s.session_hash = ?
      AND s.revoked_at IS NULL
      AND s.expires_at > ?
  `).get(sha256(token), nowSeconds);
  if (!session) return null;
  return {
    token,
    sessionHash: session.session_hash,
    ownerId: session.owner_id,
    email: session.email
  };
}

function createSession(database, ownerId, config, nowSeconds) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = nowSeconds + config.sessionTtlSeconds;
  database.prepare(`
    INSERT INTO sessions (session_hash, owner_id, created_at, expires_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(sha256(token), ownerId, nowSeconds, expiresAt, nowSeconds);

  const secure = config.secureCookies ? '; Secure' : '';
  const cookie = `ams_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${config.sessionTtlSeconds}${secure}`;
  return {
    token,
    cookie,
    expiresAt,
    csrfToken: createCsrfToken(token, config.sessionSecret)
  };
}

module.exports = {
  createCsrfToken,
  createSession,
  findSession,
  hashPassword,
  isValidEmail,
  normalizeEmail,
  provisionOwner,
  readCookie,
  safeEqualText,
  sha256,
  verifyPassword
};
