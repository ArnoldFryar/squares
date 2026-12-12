import { assignments } from '../shared/games.js';

// Use the published seed as UTF-8 key text, exactly as in server/logic.js.
export async function verifyDraw({ drawSeed, rowDigits, colDigits, gameType, config, slotMap }) {
  if (!drawSeed || (!slotMap && ![rowDigits, colDigits].every((a) => Array.isArray(a) && a.length === 10))) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(drawSeed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  async function matches(axis, displayed, numbers = Array.from({ length: 10 }, (_, i) => i)) {
    if (!numbers.length || numbers.length !== displayed.length) return false;
    for (let i = numbers.length - 1; i > 0; i--) {
      const hash = await crypto.subtle.sign('HMAC', key, enc.encode(`${axis}:${i}`));
      const j = new DataView(hash).getUint32(0) % (i + 1);
      [numbers[i], numbers[j]] = [numbers[j], numbers[i]];
    }
    return numbers.every((value, i) => value === displayed[i]);
  }
  if (slotMap) return matches(gameType, slotMap, assignments(gameType, config));
  return await matches('rows', rowDigits) && await matches('cols', colDigits);
}
