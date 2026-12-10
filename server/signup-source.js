import { parseCookies } from './auth.js';

const COOKIE = 'sq_signup_source';
const SEARCH_HOSTS = {
  'google.com': 'google',
  'bing.com': 'bing',
  'search.yahoo.com': 'yahoo',
  'duckduckgo.com': 'duckduckgo',
};

function label(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_.-]{0,63}$/.test(normalized) ? normalized : null;
}

function attribution(source, medium, campaign, content) {
  const normalizedSource = label(source);
  if (!normalizedSource) return null;
  return {
    source: normalizedSource,
    medium: label(medium),
    campaign: label(campaign),
    content: label(content),
  };
}

function searchSource(referrer) {
  try {
    const url = new URL(referrer);
    if (url.protocol !== 'https:') return null;
    const host = url.hostname.replace(/^www\./, '');
    return Object.hasOwn(SEARCH_HOSTS, host) ? SEARCH_HOSTS[host] : null;
  } catch {
    return null;
  }
}

export function readSignupSource(req) {
  try {
    const stored = JSON.parse(parseCookies(req)[COOKIE] || 'null');
    return attribution(stored?.source, stored?.medium, stored?.campaign, stored?.content);
  } catch {
    return null;
  }
}

function cookieOptions(req) {
  return { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/' };
}

// Keep the first identifiable visit during this browser session, without saving a referrer URL.
export function captureSignupSource(req, res, next) {
  res.set('Cache-Control', 'private, no-cache');
  if (!req.user && !readSignupSource(req)) {
    const { utm_source, utm_medium, utm_campaign, utm_content } = req.query;
    const source = attribution(utm_source, utm_medium, utm_campaign, utm_content)
      || attribution(searchSource(req.get('Referer')), 'organic');
    if (source) res.cookie(COOKIE, JSON.stringify(source), cookieOptions(req));
  }
  next();
}

export function clearSignupSource(req, res) {
  res.clearCookie(COOKIE, cookieOptions(req));
}
