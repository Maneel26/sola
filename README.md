# Sola

**See your dollar pay in pounds, before it lands.** Sola is a personal finance app for people in the UK who are paid in US dollars (built first for Mercor payouts through Stripe). It reads payout emails automatically, estimates what each payout will be worth in pounds, tells you when it should arrive, and keeps a running total for the UK tax year, including how much is lost in conversion.

Designed and built by [Emmanuel Edokpa](https://edokpa.com), a product designer, using Claude Code. I use it every day on my iPhone.

![Sola on iPhone: Home with the tax-year total and a payout on its way, Insights, and a payout's details (sample data)](docs/screens.png)

## The problem

When you're paid in dollars, you don't know what you've actually earned until the money reaches your UK bank. The exchange rate moves, the payment provider keeps a cut, and keeping a tax-year total means doing sums by hand. Sola does all of that for you, with no manual logging.

## What it does

- **Automatic payout tracking.** A small Google Apps Script checks Gmail (read-only) every 5 minutes for payout emails and sends new ones to the server. No forwarding rules, no typing amounts.
- **Estimate in pounds.** Each payout is converted with daily ECB exchange rates and your provider's learned conversion cut, so the estimate matches what actually reaches your bank.
- **Learns your real rate.** Confirm what landed once ("How much reached your bank?") and Sola works out the hidden cut and uses it for every estimate after that.
- **Notifications.** "On its way" when a payout is detected and "Should be in your bank" on the day it lands, sent as Web Push straight to the home-screen app.
- **Insights.** Money in by month, the exchange-rate trend, what the cut costs you per £100, and a running UK tax-year total (resets on 6 April).
- **Convert.** A quick dollar-to-pound converter at your real rate.
- **Edge cases handled.** Unreadable emails, combined deposits, payouts read late, stale exchange rates and a monthly "did this amount arrive?" check.
- **Your data, your control.** CSV export through the share sheet, and "Delete my data" in Settings.

## How it works

```
Gmail ──(Apps Script, read-only)──► Supabase Edge Function: inbound-email
                                         │ parse email → payout
                                         ▼
                        Postgres (row-level security) ◄── hourly rates job (ECB)
                                         │                      │
                                         ▼                      ▼
                         Sola app (React, installable)   Web Push notifications
```

- **Parsing** (`server/parser`) turns a payout email into `{ usdCents, paidOn, promisedBusinessDays }`, or marks it as not a payout or failed. It's pure TypeScript, so the same code runs in Node tests and in Deno on Supabase.
- **Estimates** (`server/estimate`) combine the market rate on the paid date with the learned cut, and refine them as rates become final.
- **Web Push** (`server/push/webpush.ts`) does the payload encryption (RFC 8291) and VAPID signing with WebCrypto, with no third-party push service and no Apple Developer Program needed. The tests decrypt its output with an independent library to prove it's correct.
- **Security.** Every table uses row-level security, and the app can only change its own notification settings (column grants). Each user's Gmail script gets its own key, and a script running from the wrong Gmail account is refused with a clear reason.
- **Hosting.** The app is a static build served by a Cloudflare Worker. The backend runs on Supabase's free tier. Running Sola costs nothing.

## Tech stack

React 19 · TypeScript · Vite · Supabase (Postgres, Auth, Edge Functions on Deno, pg_cron, row-level security) · Google Apps Script · Web Push (VAPID) · Cloudflare Workers · Node test runner

## How I built it

I identified the problem from my own experience, designed the app (screens and flows in Paper), wrote the build spec, and directed the build in 10 stages with Claude Code, which wrote the code. I tested each stage on my own iPhone and refined it from real use, such as changing how late emails are handled after the Gmail script stalled for 11 days. The project has **106 automated tests** across the app and the server.

## Project structure

```
app/      React app (screens, sheets, charts, push subscription), deployed to Cloudflare
server/   Email parser, estimates, Web Push, Supabase Edge Functions and SQL migrations,
          and the Gmail Apps Script
```

## Run it locally

```bash
# App
cd app
npm install
npm run dev          # http://localhost:5173 (add ?demo for sample data)
npm test

# Server tests
cd ../server
npm install
npm test
```

The app needs a `.env` with `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` and `VITE_VAPID_PUBLIC_KEY`. Backend setup (Supabase project, Gmail script and secrets) is described in [server/SETUP-email.md](server/SETUP-email.md).

## Status

Version 1 is live and in daily use by me. Next: opening it up to other people, and adding guidance for Self Assessment tax.

The demo data and test fixtures use made-up names and amounts.
