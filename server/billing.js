import { TYPES } from '../shared/games.js';
// Per-board billing with Stripe Checkout. Without STRIPE_SECRET_KEY, billing is off
// and every board is free.
import Stripe from 'stripe';
import { query } from './db.js';

const key = process.env.STRIPE_SECRET_KEY;
const stripe = key ? new Stripe(key) : null;
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || '';

export const billing = {
  enabled: !!stripe,
  priceCents: Math.max(50, parseInt(process.env.BOARD_PRICE_CENTS || '500', 10) || 500),
  freeBoards: Math.max(0, parseInt(process.env.FREE_BOARDS ?? '1', 10) || 0),
  testMode: !!key && key.startsWith('sk_test_'),
};

export async function freeBoardsLeft(userId) {
  const { rows } = await query('SELECT free_used FROM users WHERE id = $1', [userId]);
  return Math.max(0, billing.freeBoards - (rows[0]?.free_used || 0));
}

// Decide how a new pool starts: activated for free, or waiting on payment.
export async function activationForNewPool(user, execute = query) {
  if (user.is_owner) return { activated: true, activation: 'owner' };
  if (!billing.enabled) return { activated: true, activation: 'unbilled' };
  // Claim a free credit atomically so two quick creates can't both use the last one.
  const { rows } = await execute(
    'UPDATE users SET free_used = free_used + 1 WHERE id = $1 AND free_used < $2 RETURNING free_used',
    [user.id, billing.freeBoards],
  );
  if (rows.length) return { activated: true, activation: 'free' };
  return { activated: false, activation: 'pending' };
}

export async function createCheckout({ user, pool, origin }) {
  if (!stripe) throw new Error('Billing is not set up');
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer_email: user.email,
    client_reference_id: String(user.id),
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: billing.priceCents,
          product_data: { name: 'GotSquares ' + TYPES[pool.game_type], description: pool.name.slice(0, 200) },
        },
      },
    ],
    metadata: { pool_id: String(pool.id), user_id: String(user.id) },
    success_url: `${origin}/admin/p/${pool.slug}?checkout={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/admin/p/${pool.slug}?checkout=cancelled`,
  });
  await query('INSERT INTO payments (user_id, pool_id, stripe_session_id, amount_cents) VALUES ($1,$2,$3,$4)', [
    user.id, pool.id, session.id, billing.priceCents,
  ]);
  return session.url;
}

// Marks a pool active if the Checkout session is paid. Safe to call more than once.
export async function settleSession(session) {
  if (!session || session.payment_status !== 'paid') return null;
  const poolId = Number(session.metadata?.pool_id);
  if (!poolId) return null;
  await query(`UPDATE payments SET status = 'paid', paid_at = COALESCE(paid_at, now()) WHERE stripe_session_id = $1`, [session.id]);
  const { rows } = await query(
    `UPDATE pools SET activated = true, activation = 'paid' WHERE id = $1 AND activated = false RETURNING slug`,
    [poolId],
  );
  // A retried webhook finds the board already active; look its slug up so callers can still notify viewers.
  const slug = rows[0]?.slug ?? (await query('SELECT slug FROM pools WHERE id = $1', [poolId])).rows[0]?.slug;
  return { poolId, newlyActivated: rows.length > 0, slug };
}

export async function confirmSession(sessionId, poolId) {
  if (!stripe) throw new Error('Billing is not set up');
  const session = await stripe.checkout.sessions.retrieve(String(sessionId));
  if (Number(session.metadata?.pool_id) !== poolId) throw new Error('That payment belongs to a different board');
  const r = await settleSession(session);
  if (!r) throw new Error('Payment has not gone through yet');
  return r;
}

export function parseWebhook(rawBody, signature) {
  if (!stripe || !webhookSecret) throw new Error('Webhook not configured');
  return stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
}
