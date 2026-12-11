# Build step 2 setup: reading payout emails

Free: no domain, no paid services. It uses your Gmail, a Google Apps Script, and a free Supabase project.

```
Your Gmail
   │  every 5 min: Apps Script searches from:mercor.com subject:"Payout Notification" (read-only)
   ▼
server/gmail-script/Code.js
   │  POST JSON + x-sola-secret, one request per new email
   ▼
Supabase Edge Function inbound-email  (server/supabase/functions)
   │  stores an emails row, runs the Mercor parser
   ▼
payouts row  (status on_its_way)
```

Only emails matching that search ever leave your Gmail. On its first run the script also picks up your past Mercor payout emails.

## 1. Supabase (free project)

Replace `YOUR_PROJECT_REF` below with your own Supabase project ref. Keep your `INBOUND_SECRET` in `server/.sola-secret`, which git ignores. The steps below were written for Supabase CLI 3.0.

1. Create a project at supabase.com. Note the **project ref**, the part before `.supabase.co` in the project URL.
2. You don't need to install the Supabase CLI: `npx supabase` downloads and runs it through Node.
3. From `server/`, link the project and create the tables:

```bash
npx supabase login
```

```bash
npx supabase link --project-ref <project-ref> --yes
```

```bash
npx supabase db push --remote
```

4. Make a shared secret, then save it in Supabase:

```bash
openssl rand -hex 32
```

```bash
npx supabase secrets set INBOUND_SECRET=<the value openssl printed>
```

5. Deploy the function:

```bash
npx supabase functions deploy inbound-email --no-verify-jwt --use-api --yes
```

`--use-api` bundles the function on Supabase's side, so Docker isn't needed. `--no-verify-jwt` is needed because the script authenticates with the shared secret, not a Supabase login. The function refuses every request until `INBOUND_SECRET` is set.

6. In the Supabase SQL editor, create your user row with the Gmail address the script will run in, in lower case:

```sql
insert into users (name, inbound_address) values ('Alex', 'you@gmail.com');
```

## 2. Google Apps Script (free)

1. Go to script.google.com while signed in to the Gmail that gets Mercor's emails, and create a new project. Name it "Sola".
2. Paste `server/gmail-script/Code.js` into `Code.gs`, replacing what's there.
3. Project Settings (gear icon) → tick **Show "appsscript.json" manifest file in editor**. Paste `server/gmail-script/appsscript.json` into it. This turns on the Gmail service and limits the script to read-only Gmail access.
4. Project Settings → **Script properties** → add:
   - `SOLA_URL` = `https://<project-ref>.supabase.co/functions/v1/inbound-email`
   - `SOLA_SECRET` = the same secret as above
5. Back in the editor, pick `setup` in the function menu and press **Run**. Google asks for permission. Because the script is yours and unpublished, it shows "Google hasn't verified this app": choose Advanced → Go to Sola. `setup` sends your past payouts and starts a 5-minute timer.

## 3. Check it

1. In the Apps Script **Executions** log, the run shows one line per email (`201` for a new payout) and a summary like `{"sent":2,"skipped":0,"retryLater":0}`.
2. Supabase → Table editor → `payouts` should show one row per Mercor payout, including `usd_cents` 75300 on `paid_on` 2026-10-28.
3. Run `checkMail` again. It should report everything as `skipped` and add no new rows.

## If something goes wrong

- **`retryLater` is above 0:** the script keeps those emails and tries again every 5 minutes, so nothing is lost. The log shows the status code:
  - `401`: the secret differs between Apps Script and Supabase.
  - `404`: there's no `users` row for that Gmail address.
  - `5xx`: Supabase had a problem; check Supabase → Edge Functions → inbound-email → Logs.
- **Supabase paused your project:** free projects pause after about a week with too little activity. Restore it from the dashboard; the script catches up on its next run.
- **Stop Sola reading your Gmail:** delete the trigger in Apps Script (Triggers, the clock icon), or remove access at myaccount.google.com → Security → Third-party connections.

## Run the tests locally

From `server/`, run the 22 tests (parser, HTML to text, Edge Function, Gmail script):

```bash
node --test parser/*.test.ts supabase/functions/inbound-email/handler.test.ts gmail-script/Code.test.ts
```
