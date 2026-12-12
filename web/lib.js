import { useEffect, useRef, useState, useCallback } from 'react';

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty */
  }
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// Recording mode hides pot, prices and paid markers so the board can be screen-recorded for social
// posts. Turn it on with ?record=1 and off with ?record=0; it lasts for the browser tab.
export function initRecordMode() {
  try {
    const flag = new URLSearchParams(window.location.search).get('record');
    if (flag === '1') sessionStorage.setItem('gs-record', '1');
    if (flag === '0') sessionStorage.removeItem('gs-record');
    document.documentElement.classList.toggle('record-mode', sessionStorage.getItem('gs-record') === '1');
  } catch {
    /* storage unavailable */
  }
}

export const money = (cents) => {
  const v = (Number(cents) || 0) / 100;
  return v.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: v % 1 ? 2 : 0 });
};

export const fmtTime = (iso) =>
  iso
    ? new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : '';

export { PERIOD_SHORT } from '../shared/scoring.js';

export const STATUS_META = {
  pending: { label: 'Not active', tone: 'gray' },
  open: { label: 'Open', tone: 'green', hint: 'Squares are up for grabs' },
  locked: { label: 'Locked', tone: 'blue', hint: 'Board is locked' },
  live: { label: 'Live', tone: 'red', hint: 'Game in progress' },
  final: { label: 'Final', tone: 'gray', hint: 'Game over' },
  expired: { label: 'Expired', tone: 'gray', hint: 'The game ended before the draw' },
};

// Loads a pool and keeps it fresh with server-sent events.
export function usePool(url, slug) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const urlRef = useRef(url);
  urlRef.current = url;

  const reload = useCallback(async () => {
    try {
      setData(await api(urlRef.current));
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, []);

  useEffect(() => {
    reload();
    if (!slug) return undefined;
    let timer;
    const es = new EventSource(`/api/pools/${slug}/stream`);
    es.addEventListener('change', () => {
      clearTimeout(timer);
      timer = setTimeout(reload, 150);
    });
    const onVis = () => document.visibilityState === 'visible' && reload();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      es.close();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [slug, url, reload]);

  const kickoff = data?.pool?.gameType === 'props' && data.pool.status === 'open' && data.pool.gameTime;
  useEffect(() => {
    if (!kickoff) return;
    const ms = new Date(kickoff).getTime() - Date.now();
    const timer = setTimeout(reload, Math.min(2147483647, Math.max(1000, ms + 500)));
    return () => clearTimeout(timer);
  }, [kickoff, reload, data]);

  return { data, error, reload };
}

// Player's own claim tokens live in localStorage so they can release squares.
const claimKey = (slug) => `sq_claims_${slug}`;
export function getClaims(slug) {
  try {
    return JSON.parse(localStorage.getItem(claimKey(slug)) || '[]');
  } catch {
    return [];
  }
}
export function saveClaims(slug, claims) {
  try {
    localStorage.setItem(claimKey(slug), JSON.stringify(claims));
  } catch {
    /* storage unavailable */
  }
}
export function getProfile() {
  try {
    return JSON.parse(localStorage.getItem('sq_profile') || '{}');
  } catch {
    return {};
  }
}
export function saveProfile(p) {
  try {
    localStorage.setItem('sq_profile', JSON.stringify(p));
  } catch {
    /* storage unavailable */
  }
}

export function shareUrl(slug) {
  return `${window.location.origin}/p/${slug}`;
}

export async function shareLink(slug, title) {
  const url = shareUrl(slug);
  if (navigator.share) {
    try {
      await navigator.share({ title, text: `Join the game: ${title}`, url });
      return 'shared';
    } catch {
      /* fall through to copy */
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    window.prompt('Copy this link', url);
    return 'prompted';
  }
}
