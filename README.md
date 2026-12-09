# Squares

A self-hosted football squares pool manager. Create a 10x10 board, share one link, let players claim squares from their phones, track who has paid, draw the numbers and let live scores fill in the winners.

The app never handles money. Payments happen offline; the commissioner marks squares paid.

## Features

- **Commissioner dashboard** behind a single password. Run as many pools as you like.
- **Game picker** for NFL and NBA with live scoring from the [balldontlie](https://www.balldontlie.io) API (free tier works), or enter teams and scores manually.
- **No-account player flow**: open the link or scan the QR code, tap squares, type a name. Players can release their own unpaid squares while the board is open.
- **Payment tracking**: paid/unpaid per square or per player, with pot, collected and outstanding totals.
- **Verifiable draw**: numbers come from a deterministic shuffle of a random seed that is shown to everyone after the draw.
- **Live updates** over server-sent events, so every phone and TV updates within a second.
- **TV mode** (`/p/<slug>/tv`) for a big screen at the party, plus a printable board.
- **Activity log** of every claim, payment change, draw and score.
- Installable as a PWA (add to home screen).

## Run locally

```bash
npm install
npm run build
ADMIN_PASSWORD=choose-one npm start
```

Open http://localhost:3000. With no `DATABASE_URL`, data is stored in an embedded Postgres (PGlite) under `./data`, so it runs on a laptop, Raspberry Pi or NAS with nothing else installed.

For frontend development, run `npm start` in one terminal and `npm run dev` in another (Vite proxies `/api` to port 3000).

## Deploy on Railway

1. Create a project with a **Postgres** database and a service from this repo.
2. Set variables on the app service:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   - `ADMIN_PASSWORD` = your commissioner password
   - `SESSION_SECRET` = any long random string (optional; keeps logins valid if you change the password)
   - `BALLDONTLIE_API_KEY` = your balldontlie key (optional; turns on live scoring)
3. Build command `npm run build`, start command `npm start`, healthcheck path `/api/health`.
4. Generate a domain and share pool links from the dashboard.

## Environment variables

| Name | Purpose |
| --- | --- |
| `ADMIN_PASSWORD` | Commissioner password. If unset, a temporary one is printed to the logs at startup. |
| `DATABASE_URL` | Postgres connection string. If unset, uses PGlite in `DATA_DIR`. |
| `DATA_DIR` | Folder for the embedded database (default `./data`). |
| `SESSION_SECRET` | Secret for signing login cookies (default derived from the password). |
| `PORT` | HTTP port (default 3000). |
| `BALLDONTLIE_API_KEY` | Enables the game picker and live scoring. Get a free key at balldontlie.io. |
| `BALLDONTLIE_RPM` | Requests per minute your balldontlie plan allows (default 5, the free tier). |
| `POLL_MS` | Live score polling interval in ms (default 30000). |

## How winners are decided

Columns across the top belong to the away team and rows down the side to the home team. At the end of Q1, halftime, Q3 and the final (including overtime), the last digit of each team's cumulative score picks the winning square. Payout percentages are set per pool and apply to the pot (price × squares claimed).

A score entered manually always overrides the live feed for that period.
