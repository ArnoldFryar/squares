# GotSquares

Live at https://www.gotsquares.com

A self-hosted football squares pool manager. Create a 10x10 board, share one link, let players claim squares from their phones, track who has paid, draw the numbers and let live scores fill in the winners.

The app never handles money. Payments happen offline; the commissioner marks squares paid.

## Features

- **Commissioner accounts**: anyone can sign up with email and password and run their own pools. Players never need an account.
- **Per-board billing** with Stripe Checkout: a free board allowance, then a flat price per board. Optional; without Stripe keys every board is free.
- **Owner panel** for the site owner: commissioners, boards, revenue, payments and password resets.
- **Game picker** for NFL, NBA, college football and college basketball with live scoring from the [balldontlie](https://www.balldontlie.io) API, or enter teams and scores manually. NFL and NBA games work on balldontlie's free tier; college games need its paid tier for each sport. College basketball pays out at halftime and the final.
- **No-account player flow**: open the link or scan the QR code, tap squares, type a name. Players can release their own unpaid squares while the board is open.
- **Payment tracking**: paid/unpaid per square or per player, with pot, collected and outstanding totals.
- **Verifiable draw**: numbers come from a deterministic shuffle of a random seed that is shown to everyone after the draw.
- **Auto-draw**: an optional per-board setting that draws the numbers the moment the 100th square is claimed.
- **Email alerts** (with `RESEND_API_KEY`): a player who left an email address gets one email when their square wins a period, and the commissioner gets one reminder about 3 hours before kickoff if the board still has open squares. Winner emails can be turned off per board.
- **Live updates** over server-sent events, so every phone and TV updates within a second.
- **TV mode** (`/p/<slug>/tv`) for a big screen at the party, plus a printable board.
- **Activity log** of every claim, payment change, draw and score.
- Installable as a PWA (add to home screen).

## Run locally

```bash
npm install
npm run build
OWNER_EMAIL=you@example.com npm start
```

Open http://localhost:3000 and sign up with the owner email to get unlimited boards and the owner panel. With no `DATABASE_URL`, data is stored in an embedded Postgres (PGlite) under `./data`, so it runs on a laptop, Raspberry Pi or NAS with nothing else installed.

For frontend development, run `npm start` in one terminal and `npm run dev` in another (Vite proxies `/api` to port 3000).

## Deploy on Railway

1. Create a project with a **Postgres** database and a service from this repo.
2. Set variables on the app service:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   - `OWNER_EMAIL` = the email you'll sign up with as the site owner
   - `SESSION_SECRET` = any long random string (keeps people logged in across restarts)
   - `STRIPE_SECRET_KEY` = your Stripe secret key (optional; turns on per-board billing)
   - `BALLDONTLIE_API_KEY` = your balldontlie key (optional; turns on live scoring)
3. Build command `npm run build`, start command `npm start`, healthcheck path `/api/health`.
4. Generate a domain and share pool links from the dashboard.

## Environment variables

| Name | Purpose |
| --- | --- |
| `OWNER_EMAIL` | The account with this email is the site owner: unlimited free boards and the owner panel. |
| `SESSION_SECRET` | Secret for signing login cookies. Set it, or everyone is logged out on each restart. |
| `STRIPE_SECRET_KEY` | Enables per-board billing via Stripe Checkout. Use an `sk_test_` key to try it safely. |
| `STRIPE_WEBHOOK_SECRET` | Optional. Verifies Stripe webhooks at `/api/stripe/webhook` as a backup to the return-page check. |
| `RESEND_API_KEY` | Optional. Turns on winner and reminder emails and self-serve password reset emails through [Resend](https://resend.com). Without it, the forgot-password page asks people to email you, and the owner panel makes reset links. |
| `EMAIL_REPLY_TO` | Optional. Address that receives replies to app emails, since the sender address has no inbox. |
| `EMAIL_FROM` | Sender for those emails, on a domain verified in Resend (default `GotSquares <hello@gotsquares.com>`). |
| `SITE_URL` | Base URL used in reset links and alert emails (default `https://www.gotsquares.com`). |
| `EMAIL_JOB_MS` | How often the email alert job runs, in ms (default 60000). |
| `WINNER_EMAIL_DELAY_MS` | How long a score must stay unchanged before the winner is emailed, so quick corrections don't email the wrong player (default 120000). |
| `REMINDER_LEAD_MS` | How long before kickoff the open-squares reminder goes out (default 10800000, 3 hours). |
| `REMINDER_MIN_AGE_MS` | Boards newer than this get no reminder (default 3600000, 1 hour). |
| `BOARD_PRICE_CENTS` | Price per board in cents (default 500). |
| `FREE_BOARDS` | Free boards per commissioner account (default 1). |
| `DATABASE_URL` | Postgres connection string. If unset, uses PGlite in `DATA_DIR`. |
| `DATA_DIR` | Folder for the embedded database (default `./data`). |
| `PORT` | HTTP port (default 3000). |
| `BALLDONTLIE_API_KEY` | Enables the game picker and live scoring. Get a free key at balldontlie.io. |
| `BALLDONTLIE_RPM` | Requests per minute your balldontlie plan allows (default 5, the free tier). |
| `BALLDONTLIE_RPM_<LEAGUE>` | Per-league override, for example `BALLDONTLIE_RPM_NCAAF=60` once that sport is on a paid plan. Leagues: NFL, NBA, NCAAF, NCAAB. |
| `POLL_MS` | Live score polling interval in ms (default 30000). |

## How winners are decided

Columns across the top belong to the away team and rows down the side to the home team. At the end of Q1, halftime, Q3 and the final (including overtime), the last digit of each team's cumulative score picks the winning square. Payout percentages are set per pool and apply to the pot (price × squares claimed).

A score entered manually always overrides the live feed for that period.
