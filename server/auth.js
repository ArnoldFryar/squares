import crypto from 'node:crypto';

let adminPassword = process.env.ADMIN_PASSWORD;
if (!adminPassword) {
  adminPassword = crypto.randomBytes(9).toString('base64url');
  console.warn(`\n[squares] ADMIN_PASSWORD is not set. Temporary password for this run: ${adminPassword}\n`);
}
const secret =
  process.env.SESSION_SECRET || crypto.createHash('sha256').update(`squares-session:${adminPassword}`).digest('hex');

const COOKIE = 'sq_admin';
const MAX_AGE_S = 60 * 60 * 24 * 30;

const sign = (payload) => crypto.createHmac('sha256', secret).update(payload).digest('base64url');

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

export function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

export function isAdmin(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig || !safeEqual(sign(payload), sig)) return false;
  try {
    const { exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return Date.now() < exp;
  } catch {
    return false;
  }
}

export function requireAdmin(req, res, next) {
  if (isAdmin(req)) return next();
  res.status(401).json({ error: 'Commissioner login required' });
}

const attempts = new Map();
export function checkPassword(req, password) {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const a = attempts.get(ip) || { n: 0, reset: now + 15 * 60 * 1000 };
  if (now > a.reset) Object.assign(a, { n: 0, reset: now + 15 * 60 * 1000 });
  if (a.n >= 10) return { ok: false, error: 'Too many attempts. Try again in a few minutes.' };
  const ok = safeEqual(
    crypto.createHash('sha256').update(String(password || '')).digest('hex'),
    crypto.createHash('sha256').update(adminPassword).digest('hex'),
  );
  if (!ok) {
    a.n += 1;
    attempts.set(ip, a);
    return { ok: false, error: 'Wrong password' };
  }
  attempts.delete(ip);
  return { ok: true };
}

export function setSession(req, res) {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + MAX_AGE_S * 1000 })).toString('base64url');
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${payload}.${sign(payload)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE_S}${secure}`);
}

export function clearSession(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}
