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

1. **Open each PR against `preprod`** (not `main`). The "Checks" workflow runs typecheck and
   build on it.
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

| Variable | Needed for |
| --- | --- |
| `VITE_SUPABASE_URL` | browser database/auth calls |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | browser database/auth calls |
| `VITE_SUPABASE_PROJECT_ID` | browser client |
| `SUPABASE_URL` | server functions |
| `SUPABASE_PUBLISHABLE_KEY` | server functions (auth middleware) |
| `SUPABASE_SERVICE_ROLE_KEY` | admin panel (user directory, roles, class management) |
| one AI key (see below) | AI note summaries, handwriting transcription, slide overviews |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY` | Google Calendar sync (optional, see 3c) |
| `CALENDAR_REFRESH_SECRET` (or `REMINDERS_CRON_SECRET`) | scheduled Google Calendar refresh (optional, see 3c) |
| `VITE_VAPID_PUBLIC_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `REMINDERS_CRON_SECRET` | class and meeting push reminders (optional, see 3d) |

### AI key (pluggable)

`src/lib/ai-gateway.server.ts` picks the first provider it finds:

| Set this | Provider used | Default model |
| --- | --- | --- |
| `AI_BASE_URL` + `AI_API_KEY` | any OpenAI-compatible endpoint | `gpt-4o-mini` |
| `OPENAI_API_KEY` | OpenAI | `gpt-4o-mini` |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Google AI | `gemini-3.8-flash` |

Override the model anywhere with `AI_TEXT_MODEL`.

### Lecture transcription (optional)

The Transcribe tab's AI mode uses **Whisper** when one of these is set (`src/lib/whisper.server.ts`),
otherwise it falls back to the AI key above:

| Set this | Provider used | Default model |
| --- | --- | --- |
| `GROQ_API_KEY` | Groq (fast, about $0.11 per audio hour) | `whisper-large-v3` |
| `WHISPER_API_KEY` (+ optional `WHISPER_BASE_URL`) | OpenAI or any OpenAI-compatible endpoint | `whisper-1` |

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


## 3c. Google Calendar sync (optional)

Students can connect their Google Calendar on the home page ("Coming up" card, or account menu →
Google Calendar). Their classes are added to a **"LectureLoop classes"** calendar in their Google
account (weekly recurring events, New York time, within term dates), and their primary-calendar
events for the next 14 days are shown in LectureLoop. This uses its **own** Google OAuth consent
(not the Google sign-in in 3a). Without the env vars below the Connect button is simply hidden.

### Database

Run `supabase/migrations/20261130120000_google_calendar.sql` in the Supabase SQL editor
**before** merging into `preprod` (pre-prod shares the live database). It only adds tables
(`google_calendar_connections`, `calendar_events`, `class_calendar_events`) and the function
`my_google_calendar_status()`.

### Google Cloud setup (one time)

1. [console.cloud.google.com](https://console.cloud.google.com) → pick (or create) the project
   that owns your Google sign-in client, or a new one, e.g. `lectureloop`.
2. **APIs & Services → Library → Google Calendar API → Enable.**
3. **APIs & Services → OAuth consent screen** (Google Auth Platform → Branding / Audience / Data
   access):
   - User type **External**; app name LectureLoop, support email, logo optional; app domain
     `https://lectureloop.org`, privacy policy `https://lectureloop.org/privacy`, terms
     `https://lectureloop.org/terms`; authorised domain `lectureloop.org` (and `vercel.app` for
     pre-prod).
   - **Data access → Add scopes:** `openid`, `.../auth/userinfo.email` (shown as "email"),
     `https://www.googleapis.com/auth/calendar.app.created` (create and manage the "LectureLoop
     classes" calendar and its events — nothing else in the student's calendars) and
     `https://www.googleapis.com/auth/calendar.events.readonly` (read events, used for the primary
     calendar only).
   - **Audience → Test users:** while the app is in _Testing_, add every Google account that
     should be able to connect (up to 100). Test-mode grants expire after 7 days, after which the
     app shows "Reconnect Google Calendar".
   - **Publishing / verification:** to let any student connect, click _Publish app_. The calendar
     scopes are "sensitive", so Google asks for verification (a short video of the Connect flow
     and an explanation of each scope; usually a few days to a few weeks). Until verified,
     students see an "unverified app" warning and the 100-user cap applies.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**, type **Web
   application**, name `LectureLoop Calendar`. **Authorised redirect URIs** (exactly):
   - `https://lectureloop.org/api/google/calendar/callback`
   - `https://www.lectureloop.org/api/google/calendar/callback`
   - `https://lectureloop-preprod.vercel.app/api/google/calendar/callback`
   - `http://localhost:8080/api/google/calendar/callback` (local development)

   No JavaScript origins are needed (the browser never calls Google directly). Copy the client ID
   and client secret.

### Environment variables (Vercel → Settings → Environment Variables; Production + Preview)

| Variable                     | Value                                                                                                                                                                                    |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GOOGLE_OAUTH_CLIENT_ID`     | the client ID from step 4                                                                                                                                                                |
| `GOOGLE_OAUTH_CLIENT_SECRET` | the client secret from step 4                                                                                                                                                            |
| `TOKEN_ENCRYPTION_KEY`       | `openssl rand -base64 32` (32 random bytes). Encrypts stored Google tokens (AES-256-GCM). Keep it in your password manager and don't change it: a new key makes every student reconnect. |
| `CALENDAR_REFRESH_SECRET`    | optional, `openssl rand -hex 32`; protects the scheduler endpoint below (falls back to `REMINDERS_CRON_SECRET`)                                                                          |
| `GOOGLE_OAUTH_REDIRECT_URI`  | optional; only to force one redirect URI. By default it's `<site>/api/google/calendar/callback` for the four addresses above.                                                            |

`SUPABASE_SERVICE_ROLE_KEY` must also be set (tokens live in a table only the service role can
read). Redeploy after adding them.

### How it behaves

- Refresh tokens never reach the browser or the logs; they are stored encrypted. Students can
  read only their own synced events (RLS) and their connection status.
- Saving, changing or clearing a class's times, or removing the class, updates its Google event
  straight away. Events are re-read on home page load when older than 5 minutes, with the
  "Refresh" button, and by the scheduler.
- **Scheduler:** `POST /api/google/calendar/refresh` with header
  `Authorization: Bearer <CALENDAR_REFRESH_SECRET>` refreshes every connected student whose
  events are older than 10 minutes (body `{"maxAgeMinutes": 10}` to change it, or
  `{"userId": "<uuid>"}` for one student). The push reminders tick calls the same server code
  (`refreshGoogleEventsForUser` / `refreshStaleConnections` in `src/lib/google-calendar.server.ts`).
- If a student revokes access in their Google account (or a test-mode grant expires), the card
  shows "Reconnect Google Calendar"; everything else keeps working.
- "Disconnect" revokes the grant with Google, deletes the stored tokens and synced events, and
  optionally deletes the "LectureLoop classes" calendar.

## 3d. Class and meeting push reminders (optional)

Students can turn on reminders on the home page ("Reminders" card, or account menu → Reminders).
Each device they turn it on for gets a push notification **15 and 5 minutes before** each class
with saved times (New York time, within term dates) and each timed Google Calendar event (3c),
even when LectureLoop isn't open. It uses Web Push (a service worker, `public/sw.js`, and VAPID
keys); no third-party push service account is needed. Without the env vars below the card says
"Reminders aren't available yet" and nothing is sent.

On iPhone/iPad, Web Push works only after **Add to Home Screen** (iOS 16.4+); the card explains
this, and `public/manifest.webmanifest` + `public/icons/` make the site installable.

### Database

Run `supabase/migrations/20261130130000_push_reminders.sql` in the Supabase SQL editor **before**
merging into `preprod`. It only adds tables: `push_subscriptions` (one row per device; students
see/add/delete only their own), `reminder_settings` (Classes / Meetings toggles) and
`reminder_log` (server only; its unique key makes every reminder go out once).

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
<REMINDERS_CRON_SECRET>`. Each call refreshes Google events older than 10 minutes, works out
which reminders are due, records them in `reminder_log` (so a reminder is never sent twice, even
if two calls overlap), sends them, and deletes devices the push service reports as gone
(404/410). It tolerates being up to ~2 minutes late. It also replaces a separate schedule for
`/api/google/calendar/refresh`.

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
- Notification text: `<Subject> starts in 15 min · 9:30 am · <Code>` (opens the class page) and
  `<Title> starts in 15 min · 4:00 pm` (opens the home page). Clicking focuses an open
  LectureLoop tab if there is one.
- The server only sends to the browsers' own push services (Google FCM, Mozilla, Apple, Windows).
- Testing locally: with `REMINDERS_TEST_MODE=1` (never on Vercel) the tick accepts a fake clock,
  `{"now":"2026-11-30T14:15:00Z","refreshGoogle":false}`, and devices with `http://localhost`
  endpoints (a mock push service).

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
  `consume_ai_quota` function (`supabase/migrations/20261115120000_security_hardening.sql`).
- **Browser security headers** (CSP, no framing, nosniff, referrer and permissions policies) are
  set in `vite.config.ts` and emitted into the Vercel routing config at build time. If you add
  a new third-party script, font, image or API host, add it to `CONTENT_SECURITY_POLICY`.
- **Admin activity log:** password resets, role changes, deletions, class edits, sign-up
  settings, updates and contact-inbox changes are recorded in `admin_audit_log` and shown in
  the admin panel.
- **Sessions:** the app signs a device out after 30 days without use.
- **Supabase Auth:** minimum password length 8 and re-authentication for password changes are
  on. Leaked-password protection and server-side session timeouts need the Supabase Pro plan.

## Backups (nightly, two copies)

`.github/workflows/nightly-db-backup.yml` runs every night at **midnight New York time**
(05:00 UTC; 01:00 during daylight saving) and can also be run by hand (Actions → *Nightly
database backup* → *Run workflow*). It dumps the whole production database with the Supabase
CLI (roles, schema, all data including accounts, notes, classes and transcripts), checks the
dump isn't empty or partial, **encrypts it (AES-256) with your passphrase**, and keeps:

1. **Copy 1:** the backup Supabase project's private storage bucket `db-backups`, 30 nights.
2. **Copy 2:** a GitHub Actions artifact, 30 days, **only while this repository is private**
   (artifacts of public repositories can be downloaded by any GitHub user, so the step is
   skipped with a warning while the repo is public).

GitHub emails you if a nightly run fails.

### One-time setup
1. **Create the backup project:** in Supabase, *New project* → name `lectureloop-backup`, same
   region (East US). Free plan is fine. Save its database password in your password manager.
2. **Backup project keys:** in the backup project, *Project Settings → API Keys*: copy the
   Project URL and a **secret** key.
3. **Production connection string:** in the production project, *Connect* → **Session pooler**
   → URI, and put the database password in it (reset it under *Database → Settings* if needed).
   Use the session pooler: GitHub runners can't reach the direct (IPv6) address.
4. **Passphrase:** generate one (for example `openssl rand -base64 32`) and keep it in your
   password manager. **Without it, the backups can't be opened.**
5. In GitHub, *Settings → Secrets and variables → Actions → New repository secret*, add:
   `PROD_DB_URL`, `BACKUP_PASSPHRASE`, `BACKUP_SUPABASE_URL`, `BACKUP_SUPABASE_SERVICE_KEY`.
6. Run the workflow once by hand and check it goes green and a file appears in the backup
   project's *Storage → db-backups*.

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
