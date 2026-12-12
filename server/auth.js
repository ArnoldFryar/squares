import crypto from 'node:crypto';
import { query } from './db.js';

const secret = process.env.SESSION_SECRET || (() => {
  const s = crypto.randomBytes(32).toString('hex');
  console.warn('[squares] SESSION_SECRET is not set; logins will reset when the server restarts.');
  return s;
})();
const ownerEmail = String(process.env.OWNER_EMAIL || '').trim().toLowerCase();

const COOKIE = 'sq_session';
const MAX_AGE_S = 60 * 60 * 24 * 30;

const sign = (payload) => crypto.createHmac('sha256', secret).update(payload).digest('base64url');

// Signed tokens for links in emails (such as unsubscribe), so they can't be guessed.
export const signValue = (value) => sign(`v1:${value}`).slice(0, 32);
export const checkSigned = (value, token) => safeEqual(signValue(value), String(token || ''));

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

// ---- passwords (scrypt) ----
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function verifyPassword(pw, stored) {
  const [kind, saltB64, hashB64] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64url');
  const actual = crypto.scryptSync(String(pw), Buffer.from(saltB64, 'base64url'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(actual, expected);
}

export const normEmail = (e) => String(e || '').trim().toLowerCase();
export const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200;
export const isOwnerEmail = (e) => !!ownerEmail && normEmail(e) === ownerEmail;

// ---- cookies & sessions ----
export function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

export function setSession(req, res, user) {
  const payload = Buffer.from(JSON.stringify({ uid: user.id, v: user.pw_version, exp: Date.now() + MAX_AGE_S * 1000 })).toString('base64url');
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${payload}.${sign(payload)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE_S}${secure}`);
}

export function clearSession(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function readSession(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig || !safeEqual(sign(payload), sig)) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return Date.now() < s.exp ? s : null;
  } catch {
    return null;
  }
}

// Attaches req.user (or null) on every request.
export async function loadUser(req, _res, next) {
  req.user = null;
  const s = readSession(req);
  if (s) {
    const { rows } = await query('SELECT id, email, name, pw_version, is_owner FROM users WHERE id = $1', [s.uid]);
    if (rows[0] && rows[0].pw_version === s.v) req.user = { ...rows[0], is_owner: isOwnerEmail(rows[0].email) };
  }
  next();
}

export function requireUser(req, res, next) {
  if (req.user) return next();
  res.status(401).json({ error: 'Please log in' });
}

export function requireOwner(req, res, next) {
  if (req.user?.is_owner) return next();
  res.status(403).json({ error: 'Owner only' });
}

// ---- simple per-IP rate limiting ----
const buckets = new Map();
export function rateLimit(req, key, max, windowMs) {
  const id = `${key}:${req.ip || 'unknown'}`;
  const now = Date.now();
  const b = buckets.get(id) || { n: 0, reset: now + windowMs };
  if (now > b.reset) Object.assign(b, { n: 0, reset: now + windowMs });
  b.n += 1;
  buckets.set(id, b);
  return b.n <= max;
}

// ---- password reset links ----
// Stateless and single use: the token is signed and tied to the user's pw_version, which goes up
// when the password changes, so a used or older link stops working.
const RESET_TTL_MS = 60 * 60 * 1000;

export function makeResetToken(user, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ uid: user.id, v: user.pw_version, exp: now + RESET_TTL_MS })).toString('base64url');
  return `${payload}.${sign(`reset:${payload}`)}`;
}

export function readResetToken(token, now = Date.now()) {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig || !safeEqual(sign(`reset:${payload}`), sig)) return null;
  try {
    const t = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return now < t.exp ? t : null;
  } catch {
    return null;
  }
}
