# Deploying LectureLoop to GitHub + Vercel

## Architecture (why there is only one repo)

This is a **TanStack Start** app: the React UI and the server code live in the same
project and build together.

```text
src/routes/          UI pages (frontend)
src/components/      UI components (frontend)
src/lib/*.functions.ts   server functions = the backend API (run server-side only)
src/integrations/supabase/   database + auth clients
supabase/migrations/ database schema (backend)
```

The database, authentication and file storage are hosted on Supabase. They are **not**
code in this repo, so there is nothing separate to deploy for them — Vercel only hosts the
app, and the app talks to that hosted backend.

## 1. Code

The code lives in `github.com/lalitdev14/scholar-sum-notes`. `.env` holds local values;
never commit secrets (service role key, AI keys) to it.

## 2. Deploy on Vercel

1. vercel.com → **Add New → Project** → import the GitHub repo.
2. Framework preset: **Other**. nitro detects Vercel automatically (or set `NITRO_PRESET=vercel`).
3. Build command: `npm run build` · Install command: `npm install`
   Leave the output directory empty (the build emits `.vercel/output`, which Vercel
   picks up automatically).
4. Add the environment variables below, then **Deploy**.

Every push to `main` redeploys lectureloop.org; every push to `preprod` redeploys
https://lectureloop-preprod.vercel.app (see the release flow below).

## 2a. Release flow: preprod first, then live

Nothing goes straight to the live site. Every change is tested on pre-prod first.

```text
feature branch ──PR──▶ preprod ──release PR──▶ main
                         │                       │
        lectureloop-preprod.vercel.app      lectureloop.org
```

1. **Open each PR against `preprod`** (not `main`). The "Checks" workflow runs typecheck,
   tests, lint and build on it, side by side.
2. **Merge it into `preprod`.** Vercel deploys the branch to
   **https://lectureloop-preprod.vercel.app** within a couple of minutes.
3. **Test there.** The address asks you to sign in to Vercel (Vercel Authentication is on for
   every address except lectureloop.org). Then sign in to LectureLoop as usual.
4. **Release:** open a PR from `preprod` into `main` titled "Release …", listing what it
   contains. Merging it deploys lectureloop.org.

The "Release guard" workflow fails any PR into `main` that doesn't come from `preprod`.
For an urgent fix, add the label `hotfix` to the PR to allow it, then merge `main` back
into `preprod` afterwards so the two stay in step.

### Pre-prod shares the live database

Pre-prod uses the same Supabase project as lectureloop.org. So:

- Test with test accounts (for example `zz-test-…@nyu.edu`) and delete them afterwards.
  Don't change or delete real students' data.
- A database change (`supabase/migrations/…`) must be run in Supabase **before** the PR is
  merged into `preprod`, and it must not break the code that is live on `main`
  (add columns or tables; don't rename or drop ones the live code uses).

### One-time setup (dashboard settings)

- **Vercel → Settings → Environment Variables:** edit `SUPABASE_SERVICE_ROLE_KEY` and
  `GOOGLE_GENERATIVE_AI_API_KEY` and also tick **Preview** (or Preview for the branch
  `preprod` only). Without them, AI features and admin tools fail on pre-prod.
- **Supabase → Authentication → URL Configuration → Redirect URLs:** add
  `https://lectureloop-preprod.vercel.app/**` (needed for Google sign-in on pre-prod).
- Account emails (confirm sign-up, reset password) always link to lectureloop.org, because
  they use the Supabase Site URL. Test those flows on the live site.
- To let someone without a Vercel account test pre-prod: Vercel → Settings → Deployment
  Protection → create a shareable link (or turn protection off for previews).

## 3. Environment variables

Copy them from `.env.example`. Set each one for **Production, Preview and Development**.

| Variable                                                                                                   | Needed for                                                                                                          |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `VITE_SUPABASE_URL`                                                                                        | browser database/auth calls                                                                                         |
| `VITE_SUPABASE_PUBLISHABLE_KEY`                                                                            | browser database/auth calls                                                                                         |
| `VITE_SUPABASE_PROJECT_ID`                                                                                 | browser client                                                                                                      |
| `SUPABASE_URL`                                                                                             | server functions                                                                                                    |
| `SUPABASE_PUBLISHABLE_KEY`                                                                                 | server functions (auth middleware)                                                                                  |
| `SUPABASE_SERVICE_ROLE_KEY`                                                                                | admin panel (user directory, roles, class management)                                                               |
| `ADMIN_AUDIT_PEPPER`                                                                                       | admin portal: secret mixed into the IP and email hashes in the audit log and sign-in throttle (server-only, see 3e) |
| one AI key (see below)                                                                                     | AI note summaries, handwriting transcription, slide overviews                                                       |
| `TUTOR_AI_BASE_URL`, `TUTOR_AI_API_KEY`, `TUTOR_AI_MODEL`                                                  | Concept tutor chatbot LLM (optional, falls back to the AI key; see below)                                           |
| `TUTOR_ENABLED`, `TUTOR_DAILY_TOKENS_*`, `TUTOR_GLOBAL_DAILY_TOKENS`, …                                    | Concept tutor cost guard (optional; safe defaults — see "Tutor token limits" below)                                 |
| `VITE_VAPID_PUBLIC_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `REMINDERS_CRON_SECRET` | class push reminders (optional, see 3d)                                                                             |

### AI key (pluggable)

`src/lib/ai-gateway.server.ts` picks the first provider it finds:

| Set this                       | Provider used                  | Default model      |
| ------------------------------ | ------------------------------ | ------------------ |
| `AI_BASE_URL` + `AI_API_KEY`   | any OpenAI-compatible endpoint | `gpt-4o-mini`      |
| `OPENAI_API_KEY`               | OpenAI                         | `gpt-4o-mini`      |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Google AI                      | `gemini-3.8-flash` |

Override the model anywhere with `AI_TEXT_MODEL`.

### Concept tutor LLM (optional)

The **Concept tutor** chatbot (class page and dashboard → "Ask the tutor") talks to any
OpenAI-compatible chat endpoint (`/chat/completions` with streaming). Server-only — never `VITE_`:

| Variable            | Meaning                                                                     | Default                                      |
| ------------------- | --------------------------------------------------------------------------- | -------------------------------------------- |
| `TUTOR_AI_BASE_URL` | base URL of the endpoint, e.g. `https://api.example.com/v1`                 | — (use the AI key above)                     |
| `TUTOR_AI_API_KEY`  | its key, sent as `Authorization: Bearer …` (optional for keyless endpoints) | —                                            |
| `TUTOR_AI_MODEL`    | model id                                                                    | `gpt-4o-mini` (or the main provider's model) |

Without `TUTOR_AI_BASE_URL` the tutor falls back to the AI key above (`TUTOR_AI_MODEL` still
overrides the model). With nothing configured the panel says "The tutor isn't set up yet".
Daily limits (Free 20, Pro 200, Pro Plus 600 messages, UTC) are counted in `ai_usage` (feature `tutor`) by the
server with `SUPABASE_SERVICE_ROLE_KEY`, which must be set. Redeploy after changing these.

#### Tutor token limits (cost guard)

The tutor bounds LLM spending per answer, per student per day and site-wide per day. Every
limit is a server env var (no `VITE_`); leave a variable unset for its default. Invalid values
(empty, text, `0`, negative, decimals) are ignored and the default is used, so a typo can't
remove a limit. Redeploy after changing them.

| Variable                           | Meaning                                                                                                                                                       | Default                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `TUTOR_ENABLED`                    | kill switch: `false` (or `0` / `off` / `no`) turns the tutor off — the panel says "The tutor is turned off" and the API returns 503 without calling the model | on                       |
| `TUTOR_MAX_OUTPUT_TOKENS_SIMPLE`   | output cap per answer, Simple level                                                                                                                           | `450`                    |
| `TUTOR_MAX_OUTPUT_TOKENS_STANDARD` | output cap per answer, Standard level                                                                                                                         | `800`                    |
| `TUTOR_MAX_OUTPUT_TOKENS_DEEP`     | output cap per answer, In depth level                                                                                                                         | `1300`                   |
| `TUTOR_HISTORY_MAX_MESSAGES`       | earlier messages sent with each question (max 12)                                                                                                             | `8`                      |
| `TUTOR_HISTORY_MAX_CHARS`          | total characters of those messages                                                                                                                            | `6000`                   |
| `TUTOR_HISTORY_ANSWER_MAX_CHARS`   | each earlier tutor answer is shortened to this                                                                                                                | `1500`                   |
| `TUTOR_NOTES_MAX_CHARS`            | "Use my notes" excerpt                                                                                                                                        | `4000`                   |
| `TUTOR_DAILY_TOKENS_FREE`          | tokens per Free student per day (UTC)                                                                                                                         | `40000`                  |
| `TUTOR_DAILY_TOKENS_PRO`           | tokens per Pro student per day (UTC)                                                                                                                          | `300000`                 |
| `TUTOR_DAILY_TOKENS_PRO_PLUS`      | tokens per Pro Plus student per day (UTC); never less than Pro                                                                                                | `900000`                 |
| `TUTOR_MIN_TOKENS_LEFT`            | a question is refused when fewer tokens than this are left today                                                                                              | `500`                    |
| `TUTOR_PER_MINUTE`                 | questions per student per minute ("Slow down a little…" after that)                                                                                           | `5`                      |
| `TUTOR_DAILY_MESSAGES_FREE`        | messages per Free student per day (UTC)                                                                                                                       | `20`                     |
| `TUTOR_DAILY_MESSAGES_PRO`         | messages per Pro student per day (UTC)                                                                                                                        | `200`                    |
| `TUTOR_DAILY_MESSAGES_PRO_PLUS`    | messages per Pro Plus student per day (UTC); never less than Pro                                                                                              | `600`                    |
| `TUTOR_GLOBAL_DAILY_TOKENS`        | tokens per day for **all** students together; when reached the tutor "is resting for today"                                                                   | unset = no site-wide cap |

How it works: tokens are the provider's reported input + output usage (estimated at ~4
characters per token when the provider doesn't report it) and are stored in `ai_usage` with
feature `tutor_tokens` (no migration). Before each call the server holds an estimate (prompt +
the level's output cap) from the student's budget, then corrects it to the real figure when the
answer ends; a provider failure before any text is not charged, and a stopped answer is charged
for the prompt and the text streamed so far. The per-minute limit is kept in each server
instance's memory and the site-wide total is cached for up to 60 seconds per instance, so with
several instances either can be exceeded slightly; the per-student daily budgets are enforced
in the database. Admins see today's figures in the admin portal → Overview → "Tutor usage today".

Worst case at the defaults: an In depth answer uses at most about 4,300 tokens (≈ 450 system
prompt + 1,000 notes + 1,500 history + 1,300 output). So a Free student can use about
**44,000 tokens a day** (40,000 + one last answer started with ≥ 500 left) and a Pro student
about **305,000**, and a Pro Plus student about **905,000**. Multiply by your active students to size `TUTOR_GLOBAL_DAILY_TOKENS`.

**Also set a hard monthly spending limit (budget cap) in your LLM provider's dashboard** for the
key in `TUTOR_AI_API_KEY`. It is the final backstop if anything here is misconfigured, and a
separate key just for the tutor makes its spending easy to see.

Most of these can also be changed without a redeploy in the admin portal → **Concept tutor**
(see "3h. Tutor settings in the admin panel"); an admin setting overrides the env var.

### Lecture transcription (optional)

The Transcribe tab's AI mode uses **Whisper** when one of these is set (`src/lib/whisper.server.ts`),
otherwise it falls back to the AI key above:

| Set this                                          | Provider used                            | Default model      |
| ------------------------------------------------- | ---------------------------------------- | ------------------ |
| `GROQ_API_KEY`                                    | Groq (fast, about $0.11 per audio hour)  | `whisper-large-v3` |
| `WHISPER_API_KEY` (+ optional `WHISPER_BASE_URL`) | OpenAI or any OpenAI-compatible endpoint | `whisper-1`        |

Override the model with `WHISPER_MODEL` (e.g. `whisper-large-v3-turbo`, `gpt-4o-transcribe`).
When Whisper is configured, AI mode becomes the default in the Transcribe tab.

## 3a. Google sign-in

Google sign-in uses the Supabase project's own Google provider.

1. In Supabase → Authentication → Providers, enable **Google** with your own Google
   OAuth client ID and secret.
2. In Supabase → Authentication → URL Configuration, add your domain to **Site URL**
   and **Redirect URLs** (for the custom domain, both `https://lectureloop.org` and
   `https://www.lectureloop.org`; add `http://localhost:8080` for local dev).

## 3b. Moving to your own Supabase project (recommended)

The app now runs on its own Supabase project (`ytxsplbzohecawbdskgz`, us-east-1).
These are the steps used to set it up, for reference or for a new environment:

1. Create a project at supabase.com.
2. Run every file in `supabase/migrations/` **in filename order** (SQL editor or
   `supabase db push`). They create all tables, roles, RLS policies, helper functions
   and the two private storage buckets (`handwriting`, `lecture-slides` with a 20 MB limit).
   To carry over existing users and data, run the backup's `restore.sql` next
   (see the backup's README; user ids and passwords are preserved).
3. Upload any stored files (handwriting images, lecture slides) to the same bucket and path.
4. Authentication → Providers → enable **Google** if you want Google sign-in.
5. Copy the project URL, publishable key and service role key from
   Project Settings → API into your Vercel environment variables.
6. If you did not restore a backup, sign up and set roles in the `user_roles` table
   for the first admin.

## 3c. Google Calendar sync (removed)

Google Calendar two-way sync (REQ-2026-11-30-google-calendar-two-way-sync) was reverted before
release (REQ-2026-12-01-remove-google-calendar-sync). The app no longer asks for Google Calendar
access and has no `/api/google/calendar/*` routes. The env vars `GOOGLE_OAUTH_CLIENT_ID`,
`GOOGLE_OAUTH_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `CALENDAR_REFRESH_SECRET`,
`GOOGLE_OAUTH_REDIRECT_URI` and `GOOGLE_OAUTH_ALLOWED_ORIGINS` are unused and can be deleted from
Vercel; the "LectureLoop Calendar" OAuth client in Google Cloud can be deleted too.

The migration `supabase/migrations/20261130120000_google_calendar.sql` stays in the repo unchanged
(it already ran on the live database). Its tables are left in place and nothing drops them
automatically.

### Optional clean-up SQL

**Run only after this change is deployed to both preprod and production** (an older deployment
still reads these tables). In the Supabase dashboard → SQL editor:

```sql
drop function if exists public.my_google_calendar_status();
drop table if exists public.class_calendar_pending;
drop table if exists public.class_calendar_events;
drop table if exists public.calendar_events;
drop table if exists public.google_calendar_connections;
```

## 3d. Class push reminders (optional)

Students can turn on reminders on the home page ("Reminders" card, or account menu → Reminders).
Each device they turn it on for gets a push notification **15 and 5 minutes before** each class
with saved times (New York time, within term dates), even when LectureLoop isn't open. It uses Web Push (a service worker, `public/sw.js`, and VAPID
keys); no third-party push service account is needed. Without the env vars below the card says
"Reminders aren't available yet" and nothing is sent.

On iPhone/iPad, Web Push works only after **Add to Home Screen** (iOS 16.4+); the card explains
this, and `public/manifest.webmanifest` + `public/icons/` make the site installable.

### Database

Run `supabase/migrations/20261130130000_push_reminders.sql` in the Supabase SQL editor **before**
merging into `preprod`. It only adds tables: `push_subscriptions` (one row per device; students
see/add/delete only their own), `reminder_settings` (the Classes toggle; its `meetings` column
is no longer used) and `reminder_log` (server only; its unique key makes every reminder go out
once).

### VAPID keys (one time)

```sh
npx web-push generate-vapid-keys
```

It prints a public and a private key. Keep both in your password manager. **Use the same keys
on Production and Preview and don't change them later:** each device's subscription is tied to
the public key, so new keys stop all existing reminders until students turn them on again (and
lectureloop.org and pre-prod share the database, so they share the subscriptions too).

### Environment variables (Vercel → Settings → Environment Variables; Production + Preview)

| Variable                | Value                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `VITE_VAPID_PUBLIC_KEY` | the public key (browser; needs a redeploy because it's built into the page)                 |
| `VAPID_PUBLIC_KEY`      | the same public key (server)                                                                |
| `VAPID_PRIVATE_KEY`     | the private key (server only, never `VITE_`)                                                |
| `VAPID_SUBJECT`         | a contact for the push services, e.g. `mailto:you@example.com` or `https://lectureloop.org` |
| `REMINDERS_CRON_SECRET` | `openssl rand -hex 32`; protects the scheduler endpoint below                               |

`SUPABASE_SERVICE_ROLE_KEY` must also be set. Redeploy after adding them.

### Scheduler: Supabase pg_cron + pg_net, every minute

Vercel Hobby crons run only once a day, so the database calls the app instead:
`POST https://lectureloop.org/api/reminders/tick` with `Authorization: Bearer
<REMINDERS_CRON_SECRET>`. Each call works out which reminders are due, records them in `reminder_log` (so a reminder is never sent twice, even
if two calls overlap), sends them, and deletes devices the push service reports as gone
(404/410). It tolerates being up to ~2 minutes late.

In the Supabase dashboard → **SQL editor**, run once (replace the placeholder with the same value
as `REMINDERS_CRON_SECRET` in Vercel, right there in the editor; **never put the secret in this
repo**):

```sql
-- 1. Extensions (also under Database → Extensions).
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 2. Keep the secret in Supabase Vault (encrypted), not in the job text.
select vault.create_secret(
  '<paste REMINDERS_CRON_SECRET here>',
  'reminders_cron_secret',
  'Bearer secret for POST /api/reminders/tick'
);

-- 3. Every minute, call the live site. The secret is read from Vault on each run.
select cron.schedule(
  'lectureloop-reminders-tick',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://lectureloop.org/api/reminders/tick',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets
         where name = 'reminders_cron_secret'
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);
```

Check it's working (a row a minute, status 200, a JSON summary such as `{"sent":0,...}`):

```sql
select jobname, status, start_time from cron.job_run_details
 order by start_time desc limit 5;
select status_code, content, created from net._http_response
 order by created desc limit 5;
```

Change the secret later: `select vault.update_secret((select id from vault.secrets where name =
'reminders_cron_secret'), '<new value>');` and update Vercel. Stop it:
`select cron.unschedule('lectureloop-reminders-tick');`

**Pre-prod.** Pre-prod shares the live database, so the job above already sends reminders to
devices registered on pre-prod (with the same VAPID keys), and `reminder_log` stops the two sites
from both sending the same reminder. To exercise pre-prod's own code, call its endpoint by hand,
or add a second job only while testing. Vercel Deployment Protection blocks
`lectureloop-preprod.vercel.app`, so create a bypass secret (Vercel → Settings → Deployment
Protection → **Protection Bypass for Automation**), store it in Vault as well and send it:

```sql
select vault.create_secret('<paste the Vercel bypass secret here>', 'preprod_bypass_secret');

select cron.schedule(
  'lectureloop-reminders-tick-preprod',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://lectureloop-preprod.vercel.app/api/reminders/tick',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets where name = 'reminders_cron_secret'
      ),
      'x-vercel-protection-bypass', (
        select decrypted_secret from vault.decrypted_secrets where name = 'preprod_bypass_secret'
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);
-- When done: select cron.unschedule('lectureloop-reminders-tick-preprod');
```

(This assumes Preview uses the same `REMINDERS_CRON_SECRET`; if not, store a second secret.)

### How it behaves

- "Turn on reminders" asks for notification permission only when pressed, then saves the
  device's subscription. "Turn off", or signing out on that device, deletes only that device.
  "Send test notification" pushes to the current device.
- Notification text: `<Subject> starts in 15 min · 9:30 am · <Code>` (opens the class page).
  Clicking focuses an open LectureLoop tab if there is one. There are no meeting (Google
  Calendar) reminders.
- The server only sends to the browsers' own push services (Google FCM, Mozilla, Apple, Windows).
- Testing locally: with `REMINDERS_TEST_MODE=1` (never on Vercel) the tick accepts a fake clock,
  `{"now":"2026-11-30T14:15:00Z"}`, and devices with `http://localhost`
  endpoints (a mock push service).

## 3e. Admin portal security (two-factor, short sessions, throttling)

The admin portal (`/admin`) signs admins out after 30 minutes idle (warning at 25) and always
after 12 hours, asks them to confirm sensitive actions (role changes, setting a password,
deleting a user, bulk-deleting classes, sign-up settings, Pro plans) if their last confirmation
is more than 10 minutes old, and locks an email for 15 minutes after 5 failed admin sign-ins (or
confirmations) in 15 minutes. Every attempt is logged. Students and faculty are not affected.

**Two-factor is a switch, and it is currently OFF** (REQ-2026-12-08-admin-two-factor-off-switch):

| `require_mfa`          | Admin sign-in                                                                                         | Sensitive actions                                               |
| ---------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `false` (default, now) | email + password only; no QR code or code screen, also for admins who already set up an authenticator | "Confirm your password" (password re-entered within 10 minutes) |
| `true`                 | email + password, then an authenticator-app code (TOTP); first sign-in shows the QR code              | a fresh 6-digit code (within 10 minutes)                        |

### Turning two-factor on or off

One statement in the Supabase **SQL editor** (it works even if the settings row was deleted):

```sql
-- ON (authenticator code required for every admin):
insert into public.admin_security_settings (id, require_mfa) values (true, true)
  on conflict (id) do update set require_mfa = excluded.require_mfa;

-- OFF (password only):
insert into public.admin_security_settings (id, require_mfa) values (true, false)
  on conflict (id) do update set require_mfa = excluded.require_mfa;

-- Check:
select require_mfa, updated_at from public.admin_security_settings;
```

- No code change or redeploy is needed. The server re-reads the setting at most every 60
  seconds, so allow a minute. The database function `admin_set_role` reads it immediately.
- Every change writes a `security.require_mfa` row to the admin audit log (who, old and new
  value). Browsers can't read or change the setting; only the SQL editor and the service role can.
- Supabase → Authentication → Multi-Factor (TOTP) **can stay enabled either way**. With the
  switch off, enrolled factors are simply not asked for; they are kept, and work again as soon
  as the switch is turned on (admins without a factor then see the QR code at their next sign-in).
- Admins who are signed in when it is turned on are sent to the code (or QR) screen on their next
  admin request.
- A missing row means off. If the setting can't be read (database error), admin access is refused
  with "Admin access is paused..." rather than relaxed.
- With the switch off, a password confirmation signs the admin in again (a fresh session replaces
  the old one, which is ended). The 12-hour limit therefore counts from the latest password entry,
  and the portal page still signs out at 12 hours from the page's own sign-in.
- With the switch off, an admin who is already signed in to the student app in the same browser
  (with a password or Google) reaches the portal without the admin sign-in form, as with any aal1
  session. Turn the switch on if admin access must always require a second factor.

### Deploy order for the switch (REQ-2026-12-08-admin-two-factor-off-switch)

Run after the steps below (part 1 must already be applied); works whether or not part 2 has run.

1. **SQL editor:** run `supabase/migrations/20261208130000_admin_mfa_switch.sql` (safe to re-run).
   It creates the setting (off) and updates `admin_set_role`. The code live on `main` doesn't use
   either. Pre-prod (which shares the database) still runs the #122 code until step 2: there,
   role changes need a sign-in within the last 10 minutes.
2. Merge the PR into `preprod`, test the admin portal on pre-prod with a test admin.
3. Merge the release PR `preprod` → `main`.

Running the code before the migration is safe but closed: the portal shows "Admin access is
paused" until the migration has run.

### Deploy order for the admin security release (#122; do these in this order)

1. **Supabase → Authentication → Multi-Factor (MFA):** enable **TOTP** (authenticator app).
   Leave "enforce" off: the app enforces it for admins only (and only while `require_mfa` is on).
2. **SQL editor:** run `supabase/migrations/20261208120000_admin_security.sql`. It is safe for
   the code that is live on `main` (it only adds columns, tables, triggers and the
   `admin_set_role` function, and removes write access the live code doesn't use). Safe to re-run.
3. **Vercel → Settings → Environment Variables:** add `ADMIN_AUDIT_PEPPER` (generate with
   `openssl rand -hex 32`) for **Production and Preview**. Never commit the value.
4. Merge the PR into `preprod`, test the admin portal on pre-prod with a test admin.
5. Merge the release PR `preprod` → `main`.
6. **Only after step 5 is live:** run `supabase/migrations/20261208120100_admin_client_policies.sql`.
   This is the one exception to "run the migration before the merge": it removes the browser's
   direct read/write access to the audit log, announcements admin, contact messages and other
   admins' role rows, which the _old_ admin panel still uses. Run it earlier and the old live
   admin panel loses those pages. Safe to re-run.

### First sign-in after deploy

With the switch off (now), each admin signs in at `/admin` with email and password. After two-factor
is turned on, each admin's next sign-in shows the QR code: they scan it with an authenticator app
(Google Authenticator, 1Password, Authy...) and enter the 6-digit code. From then on every admin
sign-in needs a code.

### Recovery (an admin is locked out)

- **Lost phone / authenticator (switch on):** Supabase → Authentication → Users → the user → delete the MFA
  factor. Their next sign-in shows the QR code again. Do this only after confirming the request
  is genuine (for example in person).
- **Too many failed sign-ins:** wait 15 minutes, or in the SQL editor:
  `delete from public.admin_sign_in_attempts where created_at > now() - interval '30 minutes';`
- **The super admin:** the database refuses to remove or downgrade the _last_ super admin (even
  from the SQL editor). To hand over, first add another super admin
  (`insert into public.user_roles (user_id, role) values ('<user id>', 'super_admin');`), then
  change the old one. Keep at least two people able to reach the Supabase dashboard.

### Checking who has two-factor set up

```sql
select u.email, r.role, count(f.id) filter (where f.status = 'verified') as verified_factors
from public.user_roles r
join auth.users u on u.id = r.user_id
left join auth.mfa_factors f on f.user_id = r.user_id
where r.role in ('admin', 'super_admin')
group by u.email, r.role order by r.role, u.email;
```

### Audit log retention

Audit rows can't be edited or deleted (not even by the service role). Rows older than 2 years can
be removed with `select public.purge_admin_audit_log();` (SQL editor or service role only).

## 3f. University academic calendar (holidays, last day of classes, "class done")

REQ-2026-12-22-university-academic-calendar. The next-lecture countdown, the class timer and the
push reminder tick follow each university's academic calendar: no classes on holidays, breaks or
reading days, substitution days ("Legislative Day: classes meet according to a Monday schedule"),
and nothing after the term's last day of classes. Students can mark a class "done" (their final)
with a date, and undo it.

### Database (run before merging the PR into `preprod`; pre-prod shares the live database)

1. **SQL editor:** run `supabase/migrations/20261222120000_university_academic_calendar.sql`.
   Additive only (safe for the live code): creates `university_calendar_events` (signed-in
   users read it; no client writes, admins change it through server functions with the service
   role) and `class_completion` (own rows only, insert only for an enrolled class; removed when
   the student leaves the class). Safe to re-run.
2. **SQL editor:** run `supabase/migrations/20261222120100_seed_nyu_academic_calendar.sql`.
   Adds NYU to `universities` if no row uses `nyu.edu` (no change if NYU is already there) and
   upserts NYU's Fall 2026 and Spring 2027 dates from the NYU Bulletin academic calendar, each
   row with its `source_url`. Safe to re-run (it restores the seeded rows' labels and dates).
3. Check: `select term, kind, start_date, end_date, label from public.university_calendar_events order by start_date;`
   should list 15 rows.
4. No new environment variables. The reminder tick (`/api/reminders/tick`) reads the calendar
   with the service role it already uses.

### Maintaining the calendar

Admin portal → **Academic calendar**: list events by university and term; add, edit or delete
(each write asks for a fresh code and is written to the audit log as `calendar.event.*`). A
university admin sees only their university; the super admin chooses the university. Before
each new term, add at least its **Term starts** and **Last day of classes** (plus finals,
holidays, breaks and substitution days) from the registrar's calendar, with the source link.
Not seeded (enter them when the registrar confirms them): `term_end`, reading days, January
term, Summer 2027.

### How sections are matched to a term

- A section picked from NYU class search uses its term id (`1268` → Fall 2026, `1274` → Spring 2027).
- Times the student entered ("Your times"), Albert imports and unknown ids use the term that
  contains the section's start date, or else the day the times were saved (else today); saved
  between terms, the next term. A section whose own dates fall outside every known term (e.g. a
  January term class) keeps its own dates.
- A section's classes run from the later of its start date and the term's first day to the
  earliest of its end date, the term's last day of classes and the day before the student's
  "class done" date. Albert skip dates still apply.

## 3g. Shared class slides (duplicate check)

Enrolled students and admins can share a lecture deck (PDF or PowerPoint, up to 50 MB) with every
student of a class. Shared decks show on the class page next to each student's own decks with a
"Class" badge. Private decks (`lecture_slides`) are unchanged.

### Database (run before merging the PR into `preprod`)

Run `supabase/migrations/20261222180000_class_shared_slides.sql` in the Supabase SQL editor. It
only adds things (safe for the code that is live on `main`) and is safe to re-run:

- `class_shared_slides` (one row per shared deck, `UNIQUE (class_id, content_sha256)`) and
  `class_shared_slide_reports` (one report per student per deck), both with row-level security:
  enrolled students and admins in scope can read a class's decks (but not who uploaded them);
  rows are only inserted and deleted by the server (service role); enrolled students can report.
- `can_view_class_shared_slides(class_id)`: the read rule (enrolled, super admin, or an admin
  whose university matches the class or who has none).
- Three restrictive storage policies: browsers can never write, change or delete files under
  `shared/` in the `lecture-slides` bucket. No new bucket and no environment variables.

### How sharing works

1. The browser checks the type and size, computes the file's SHA-256 (Web Crypto) and a small
   text fingerprint (pdf.js / the PowerPoint text; 5-word shingles, 128-value MinHash plus
   per-page text hashes).
2. `startSharedSlideUpload` (server) checks the student is enrolled (or the admin's scope), the
   limit of 10 shares per student in 24 hours (admins exempt), and duplicates among the class's
   shared decks: same SHA-256 → blocked ("Open it"); ≥ 90 % content match → blocked; 70–89 % →
   warning with "Upload anyway". Decks with fewer than 40 words (scans) skip the content check
   and only get the exact check. It then issues a one-off signed upload URL for
   `shared/<class_id>/<uuid>.pdf|pptx`.
3. The browser uploads to that URL; `finishSharedSlideUpload` downloads the stored file with the
   service role, checks its type, size and SHA-256 against the claim, repeats the duplicate check
   and inserts the row. A refused file is deleted. The unique constraint settles two uploads of
   the same file at once.
4. Students open shared decks through 10-minute signed URLs from `sharedSlideUrl`. The deck is
   kept on the device once opened (offline like private decks); sharing needs internet.
5. The uploader can delete their deck; admins delete, dismiss reports and upload in
   **Admin → Shared slides** (deletes, dismissals and uploads are in the audit log). Students see
   "Shared by a classmate" or "Shared by LectureLoop"; admins see the uploader's name and email.

Limits: the content fingerprint is computed in the browser (the exact SHA-256 is the hard,
server-verified guarantee); there's no cross-class duplicate check; shared PowerPoint decks are
shown with the built-in PowerPoint view (no exact PDF copy, since browsers can't write under
`shared/`); an upload slot that is never finished leaves an orphan file under `shared/` (the
finish step deletes refused files).

## 3h. Tutor settings in the admin panel

Admin portal → **Concept tutor** (`/admin?section=tutor`) manages the tutor without code changes
or redeploys: global on/off, global instructions (≤ 2,000 characters), blocked topics (≤ 30
phrases; a matching question is declined without calling the model), integrity strictness
(Hints only / Guided steps / Full worked examples for practice problems), max output tokens per
level (100–4,000), daily message and token limits for Free, Pro and Pro Plus, the site-wide daily token
budget and the per-minute limit; per class: on/off, subject context (≤ 4,000) and extra rules
(≤ 1,000); and a preview of the exact system prompt with an optional test run (counted toward
the admin's own usage). Every admin can read the settings and edit classes in their scope; only
the super admin can change the site-wide settings. Saving asks for a fresh 6-digit code and
writes an `admin_audit_log` row (`tutor.settings.update` / `tutor.class.update`) with
before/after values.

### Migration

Apply `supabase/migrations/20261222190000_tutor_settings.sql` in the Supabase SQL editor
(idempotent; safe to run twice and safe while older code is live). It creates
`tutor_settings` (one row) and `tutor_class_settings` (one row per customised class, deleted
with the class), with CHECK constraints for every bound, RLS on and no access for browser
roles (the server reads and writes them with the service role only). Until it is applied the
tutor keeps working on env values and defaults, and the admin section shows "Run the tutor
settings migration to edit these". Deploy order doesn't matter: the code works with or without
the tables. The two Pro Plus limits need the SQL file in section 3l; until it has run those two
fields are locked and everything else saves as before.

### Precedence

For each limit: **admin setting > server env var > built-in default**. An empty field in the
admin form means "use the env var, or the default if that's unset"; numbers are clamped to safe
bounds when saved. The form shows each effective value and where it comes from (admin setting /
server env / default). The env kill switch `TUTOR_ENABLED=false` always wins over the admin
on/off switch. The core prompt rules (no raw HTML, learning topics only, notes and context are
reference material, admit uncertainty) are in code and can't be removed; admin text goes in
delimited sections after them.

Settings are cached per server instance for up to 60 seconds (the instance where the admin
saved applies them at once). `TUTOR_SETTINGS_CACHE_MS` can only lower that cache time (tests
use `0`).

## 3i. Study mode (flashcards and practice tests)

Study mode is **off for students** until a super admin turns it on.

1. In Supabase → SQL Editor, run `supabase/migrations/20261223120000_study_mode.sql` (this one
   file is everything). It only adds tables and functions, changes no existing limit, and can be
   run twice; running it again keeps the saved settings.
2. Try it: as an admin, open **Study** on pre-prod, make cards from your own notes in a class you
   are enrolled in, and judge them. Students see nothing yet.
3. When the cards are good enough: Admin → **Study mode** → _On for students_ → Save.

**Pre-prod and live share one database, so they share this switch.** Turning it on while testing
pre-prod also opens it on the live site as soon as the live site has this code. To open it on
pre-prod only, set `STUDY_ENABLED=false` for Production in Vercel first (and redeploy).

Admin → Study mode (every admin can look, only the super admin saves, with password or code; each
change is in the audit log as `study.settings.update` with before and after):

| Setting                        | Default | Notes                                                                                                        |
| ------------------------------ | ------- | ------------------------------------------------------------------------------------------------------------ |
| On for students                | off     | Admins can always try it. Turning it off deletes nothing.                                                    |
| AI cards a day, Free           | 3       | Counted in cards, 0 to 100. 0 = AI cards are Pro only. Practice tests are for Pro and Pro Plus only.         |
| AI generations a day, Pro      | 10      | One set of up to 20 cards or one practice test. Admins get 5x this.                                          |
| AI generations a day, Pro Plus | 30      | 1 to 100, never less than Pro. Needs the SQL file in section 3l.                                             |
| Whole site per day             | 200     | Everyone together, failed tries and admins included. Empty = 200. "No site-wide limit" is a separate choice. |

- Days are UTC. At the site limit students see "Study mode is resting for today"; reviewing works.
- A try that gives no usable cards is given back to the student, at most 3 a day, so a student can
  cause at most their limit + 3 AI calls. A Free student also gets back cards the AI didn't deliver. The site-wide count never goes down: if the AI provider
  is down for hours, failures can use it up; raise it in Admin for that day if needed.
- **Kill switch:** `STUDY_ENABLED=false` in Vercel (redeploy to apply) turns it off for everyone,
  admins too, whatever Admin says. No other environment variables; it uses the same AI key as
  summaries and needs `SUPABASE_SERVICE_ROLE_KEY`, like the admin portal.
- Until the SQL file has run, study mode is off and Admin → Study mode says which file to run.
- The Free card limit needs the SQL file in section 3k. Until it has run, the Free number counts
  sets of cards and practice tests, as it did before.

## 3j. Note version history

Run `supabase/migrations/20261223130000_note_versions.sql` in the Supabase SQL editor (safe while
older code is live, safe to run twice; pre-prod shares the live database, so once is enough). It
adds the `note_versions` table and a trigger on `notes` that keeps the text each save replaces.
Order doesn't matter: until it runs, notes save as before and the class page's **Version history**
says it isn't available yet. No environment variables.

- Kept: at most one version per note every 10 minutes, plus every large loss and every text
  replaced by a restore; the newest 50 per note.
- Students read only their own versions; the admin portal and service role have no access.
- A failure in the trigger never stops a note from saving. It logs
  `keep_note_version: version not kept (SQLSTATE …)` in the Postgres logs.
- To switch it off: `DROP TRIGGER notes_keep_version ON public.notes;` (kept versions stay).

## 3k. Pro trial for new accounts and the Free card limit

Run `supabase/migrations/20261223150000_pro_trial_free_cards.sql` in the Supabase SQL editor.

- It needs `20261117090000_plans.sql` and `20261223120000_study_mode.sql`. If one is missing it
  stops, changes nothing and names the file to run first.
- **The trial starts at the moment it first runs**, on pre-prod and live together (one database).
  Accounts created from then on have Pro for 7 days (168 hours) and then move to Free by
  themselves; accounts from before never get a trial. Running it again doesn't move that moment.
- It is safe while older code is live. It ends with a check: every row should say `ok = true`.
- If you ever run the plans or study mode file again, run this one again after it: they bring back
  their older versions of `my_plan()` and `study_access()`. Its check shows whether that happened.
  Then run the file in section 3l again too, if you have run it before.
- Until it has run the app works as before, and Admin → Pro plans and → Study mode name the file.
- An admin's choice always wins: approving Pro has no end date, and Admin → Pro plans → _End trial_
  moves a new account to Free at once.
- To stop giving trials: `UPDATE public.pro_trial_settings SET starts_at = 'infinity';` (this also
  ends the ones running).
- No environment variables and no scheduled job.

## 3l. Pro Plus ($9.99)

Run `supabase/migrations/20261223200000_pro_plus.sql` in the Supabase SQL editor.

- It needs, in this order, `20261117090000_plans.sql`, `20261222190000_tutor_settings.sql`,
  `20261223120000_study_mode.sql` and `20261223150000_pro_trial_free_cards.sql`. If one is missing
  it stops, changes nothing and names the file to run first.
- It changes nobody's plan and no saved setting, and can be run twice. It ends with a check: every
  row should say `ok = true`.
- **Run order:** if you ever run the plans, study mode or trial file again, run this one again after
  them (after the trial file, section 3k). Until you do, Pro Plus students have the Pro limits.
  Nobody drops to Free and nobody's Pro Plus is lost. Running the tutor settings file again is
  harmless.
- Until it has run the app works as before: Plans says "Pro Plus is coming soon", nobody can ask for
  it, and Admin → Pro plans, → Study mode and → Concept tutor name the file.
- **How it is stored:** a Pro Plus student is still `plan = 'pro'` in `user_plans`, with
  `tier = 'pro_plus'` next to it. Older code only looks at `plan`, so it treats them as Pro. Moving
  someone to Free clears the mark, so giving them Pro later gives plain Pro.
- **Until the live site has this code, approve Pro Plus requests on pre-prod.** The live admin page
  shows them as ordinary requests, and approving one there gives Pro, not Pro Plus. To correct that:
  Admin → Pro plans → _Move to Pro Plus_ on pre-prod.
- Limits: 600 tutor messages and 900,000 tokens a day (Admin → Concept tutor), 30 AI generations a
  day (Admin → Study mode). Everything else is the same as Pro. Admins keep the limits they had.
- Two optional environment variables, `TUTOR_DAILY_MESSAGES_PRO_PLUS` and
  `TUTOR_DAILY_TOKENS_PRO_PLUS`. No payment is taken in the app.

## 3m. Admin sign-ins and active users

Run `supabase/migrations/20261224180000_user_activity.sql` in the Supabase SQL editor.

- It needs no other file, changes no saved data and can be run twice. It ends with a check: every
  row should say `true`.
- Until it has run, Admin → Sign-ins shows only each account's last sign-in, and names the file.
- Counting starts when it has run and the new code is live; earlier days can't be recovered.
- It keeps one row per person per day (first use, last use, sign-in), for 30 days.

## 4. Post-deploy checklist

- Supabase Auth → URL configuration: add your Vercel domain to **Site URL** and
  **Redirect URLs**, otherwise Google sign-in and email confirmations bounce.
- Verify sign-in, dashboard, class enrollment and the admin panel on the live URL.

## Local development

```sh
bun install
cp .env.example .env   # fill in the blanks
bun run dev            # http://localhost:8080
```

## Security settings

- **AI limits (per user, per day, UTC):** 20 summaries, 80 handwriting conversions, 150 slide
  overviews, 1500 audio chunks (about 5 hours). Admins get 5x. Change them in the
  `consume_ai_quota` function (newest version:
  `supabase/migrations/20261115120000_security_hardening.sql`). Study mode has its own limits in
  Admin → Study mode (section 3i).
- **Browser security headers** (CSP, no framing, nosniff, referrer and permissions policies) are
  set in `vite.config.ts` and emitted into the Vercel routing config at build time. If you add
  a new third-party script, font, image or API host, add it to `CONTENT_SECURITY_POLICY`.
- **Admin activity log:** password resets, role changes (including ones made directly in the
  database), deletions, class edits, sign-up settings, updates and contact-inbox changes are
  recorded in `admin_audit_log` with a peppered IP hash, the browser and the assurance level, and
  shown in the admin panel (filters by actor, action and date). The log is append-only. Admin
  sign-in attempts are in `admin_sign_in_attempts` (super admins see them in the audit log page).
- **Sessions:** the app signs a device out after 30 days without use. The admin portal is
  stricter: two-factor code required, sign-out after 30 minutes idle and after 12 hours (see 3e).
- **Supabase Auth:** minimum password length 8 and re-authentication for password changes are
  on. Leaked-password protection and server-side session timeouts need the Supabase Pro plan.

## Backups (nightly, two copies)

`.github/workflows/nightly-db-backup.yml` runs every night at **midnight New York time**
(05:00 UTC; 01:00 during daylight saving) and can also be run by hand (Actions → _Nightly
database backup_ → _Run workflow_). It dumps the whole production database with the Supabase
CLI (roles, schema, all data including accounts, notes, classes and transcripts), checks the
dump isn't empty or partial, **encrypts it (AES-256) with your passphrase**, and keeps:

1. **Copy 1:** the backup Supabase project's private storage bucket `db-backups`, 30 nights.
2. **Copy 2:** a GitHub Actions artifact, 30 days, **only while this repository is private**
   (artifacts of public repositories can be downloaded by any GitHub user, so the step is
   skipped with a warning while the repo is public).

GitHub emails you if a nightly run fails.

### One-time setup

1. **Create the backup project:** in Supabase, _New project_ → name `lectureloop-backup`, same
   region (East US). Free plan is fine. Save its database password in your password manager.
2. **Backup project keys:** in the backup project, _Project Settings → API Keys_: copy the
   Project URL and a **secret** key.
3. **Production connection string:** in the production project, _Connect_ → **Session pooler**
   → URI, and put the database password in it (reset it under _Database → Settings_ if needed).
   Use the session pooler: GitHub runners can't reach the direct (IPv6) address.
4. **Passphrase:** generate one (for example `openssl rand -base64 32`) and keep it in your
   password manager. **Without it, the backups can't be opened.**
5. In GitHub, _Settings → Secrets and variables → Actions → New repository secret_, add:
   `PROD_DB_URL`, `BACKUP_PASSPHRASE`, `BACKUP_SUPABASE_URL`, `BACKUP_SUPABASE_SERVICE_KEY`.
6. Run the workflow once by hand and check it goes green and a file appears in the backup
   project's _Storage → db-backups_.

### Restoring

Download a backup (from the backup project's storage or the workflow run's artifacts), then:

```bash
scripts/backup/restore.sh lectureloop-db-YYYY-MM-DD.tar.gz.gpg "postgresql://…target…"
```

Restore into a **new, empty** Supabase project (for example the backup project when production
is down), then point `SUPABASE_URL` / `VITE_SUPABASE_URL` and the keys in Vercel at it.
Needs `gpg` and a PostgreSQL 17 `psql`.

**Not included:** uploaded files (slide PDFs/PowerPoints and handwriting images) live in
Storage, not in the database. Note text, transcripts and summaries are included.
