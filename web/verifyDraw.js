// Use the published seed as UTF-8 key text, exactly as in server/logic.js.
export async function verifyDraw({ drawSeed, rowDigits, colDigits }) {
  if (!drawSeed || ![rowDigits, colDigits].every((a) => Array.isArray(a) && a.length === 10)) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(drawSeed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  async function matches(axis, displayed) {
    const numbers = Array.from({ length: 10 }, (_, i) => i);
    for (let i = 9; i > 0; i--) {
      const hash = await crypto.subtle.sign('HMAC', key, enc.encode(`${axis}:${i}`));
      const j = new DataView(hash).getUint32(0) % (i + 1);
      [numbers[i], numbers[j]] = [numbers[j], numbers[i]];
    }
    return numbers.every((value, i) => value === displayed[i]);
  }
  return await matches('rows', rowDigits) && await matches('cols', colDigits);
}
