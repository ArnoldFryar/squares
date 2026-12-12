// Transactional email through Resend (https://resend.com). Set RESEND_API_KEY to turn it on, and
// EMAIL_FROM to a sender on a domain verified in Resend, such as "GotSquares <hello@gotsquares.com>".
const apiKey = process.env.RESEND_API_KEY || '';
const from = process.env.EMAIL_FROM || 'GotSquares <hello@gotsquares.com>';
// Where replies go, since the sending address has no inbox.
const replyTo = (process.env.EMAIL_REPLY_TO || '').trim();

export const emailEnabled = () => !!apiKey;

// replyTo overrides EMAIL_REPLY_TO for one message; headers adds extra email headers (such as List-Unsubscribe).
export async function sendEmail({ to, subject, text, html, replyTo: replyToOverride, headers }) {
  if (!apiKey) throw new Error('Email is not configured');
  const reply = (replyToOverride || replyTo || '').trim();
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, text, html, ...(reply ? { reply_to: [reply] } : {}), ...(headers ? { headers } : {}) }),
  });
  if (!res.ok) throw new Error(`Email send failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
}
