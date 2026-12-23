# PRINCE

Le Prince Business Group management system: **Next.js** (React) with a **Supabase PostgreSQL** database.

The screens, stylesheet and browser code are the same as the PHP version, so the design is unchanged.
The PHP backend has been replaced by a Next.js API with the same rules.

## Project layout

| Path | What it is |
| --- | --- |
| `app/(app)/page.tsx` | The application page. It renders the original markup (`app/(app)/body.html`). |
| `public/bar.css`, `public/script.js`, `public/backend.js` | The original stylesheet and browser code, served unchanged. `backend.js` now calls `/api`. |
| `app/api/route.ts` → `lib/server/api.ts` | JSON API (`/api?action=...`): sign-in, two-step verification, users, app data, payments. |
| `lib/server/state.ts` | Who may read and change each kind of app data, and the sale/stock checks. |
| `app/(setup)/setup` | One-time page that creates the first IT System Manager account. |
| `db/schema.mjs` | Database tables. Created or upgraded automatically on the first request. |
| `scripts/import-mysql-dump.mjs` | Copies data from the old MySQL database into Supabase. |

Screens can be moved into React components one at a time from `app/(app)/page.tsx`.

## Setup

1. Install Node.js 20.9 or later, then run `npm install`.
2. Create a Supabase project. Copy **Project > Connect > Connection string** into `DATABASE_URL` (remove the `:[YOUR-PASSWORD]` part) and put the database password in `DATABASE_PASSWORD`.
   On Vercel or other serverless hosts, use the **transaction pooler** (port 6543).
3. Copy `.env.example` to `.env.local` and fill it in. Generate `APP_KEY` with:
   `node -e "console.log('base64:'+require('crypto').randomBytes(32).toString('base64'))"`
4. Run `npm run dev` and open http://localhost:3000/setup to create the first IT account.
   The page disables itself once an account exists.
5. Open http://localhost:3000, sign in, and create staff accounts or approve sign-up requests.

Production: `npm run build` and `npm start`, or deploy to Vercel with the same environment variables.
Serve it over HTTPS. Set `APP_ENV=production`.

### Moving data from the PHP/MySQL version

1. Export the MySQL database (phpMyAdmin **Export > SQL**).
2. Point `DATABASE_URL` at an **empty** Supabase database and run:
   `npm run db:import-mysql -- path/to/prince_business.sql`
3. Use the same `APP_KEY` as the PHP app's `.env`, or staff using an authenticator app must set it up again.

Passwords keep working. The import refuses to run if the database already has users, and changes nothing if it fails.

## Configuration

All settings are environment variables (see `.env.example`).

| Setting | Purpose |
| --- | --- |
| `APP_ENV` | `local` or `production`. In production the `log` SMS/email drivers and the `fake` payment driver are disabled. Vercel's production deployment always counts as production. |
| `APP_KEY` | Encrypts authenticator-app secrets. If you change it, everyone using an authenticator app must set it up again. |
| `APP_TIMEZONE` | Time zone for request times shown to IT (default `Africa/Kigali`). |
| `DATABASE_URL` | Supabase PostgreSQL connection string, without the password. |
| `DATABASE_PASSWORD` | Supabase database password (Project Settings > Database). Paste it as-is. |
| `DATABASE_CA_CERT` | Optional Supabase CA certificate, to verify the database server's certificate. |
| `SESSION_IDLE_MINUTES` | Minutes of inactivity before sign-out (default 2). A warning appears 30 seconds before; the server expires the session too. |
| `LOGIN_MAX_FAILED_ATTEMPTS` / `LOGIN_LOCK_MINUTES` | Wrong passwords in a row before an account locks (default 3), and for how long (default 15). |
| `CRON_SECRET` | Protects the daily sales summary endpoint. Required for the summary email. |
| `DAILY_SUMMARY_EMAILS` | Comma-separated recipients of the daily sales summary. Empty: all active Owner and IT accounts with an email. |
| `TWO_FACTOR_REQUIRED_ROLES` | For example `IT,OWNER`: these users must set up two-step verification at their next sign-in. |
| `SMS_DRIVER` | `brevo`, `africastalking`, `twilio`, `log` or `none`. |
| `MAIL_DRIVER` | `brevo`, `log` or `none`. |
| `PAYMENT_DRIVER` | `pawapay`, `fake` (local testing) or `none`. |

### Brevo (SMS and email)

Set `SMS_DRIVER=brevo` and `MAIL_DRIVER=brevo`, then:

- `BREVO_API_KEY`: Brevo > **Settings > SMTP & API > API keys** (an API key, not an SMTP key).
- `MAIL_FROM_ADDRESS` / `MAIL_FROM_NAME`: the sender. The address must be a verified sender (or on a verified domain) in Brevo.
- `BREVO_SMS_SENDER`: SMS sender name, up to 11 letters and digits with no spaces (default `LePrince`). The Brevo account needs SMS credits; some countries require the sender name to be registered first.

### Other SMS providers

- **Africa's Talking** (covers MTN and Airtel Rwanda): set `AFRICASTALKING_USERNAME` (`sandbox` while testing), `AFRICASTALKING_API_KEY`, and optionally `AFRICASTALKING_SENDER_ID`.
- **Twilio**: set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM` (a phone number or a Messaging Service SID that starts with `MG`).
- Local numbers such as `0788123456` are converted to `250788123456` (`DEFAULT_COUNTRY_CODE`).

### Email

All email is sent through the Brevo API (`MAIL_DRIVER=brevo`), from `MAIL_FROM_ADDRESS`.

The IT System Manager can check both channels under **Security → Test SMS and email delivery**.

### Daily sales summary email

`vercel.json` schedules `/api/cron/daily-sales-summary` at 22:05 UTC (00:05 in Kigali); it emails the previous day's
sales (Africa/Kigali days). Vercel sends `CRON_SECRET` automatically. On another host, call it once a day with
`curl -H "Authorization: Bearer $CRON_SECRET" https://YOUR-DOMAIN/api/cron/daily-sales-summary`.
Add `?date=YYYY-MM-DD` for a specific day and `&force=1` to send a day again; otherwise each day is sent once.

### Mobile money (pawaPay)

1. Create a pawaPay account and copy the sandbox API token.
2. Set `PAYMENT_DRIVER=pawapay`, `PAWAPAY_ENV=sandbox` and `PAWAPAY_API_TOKEN`.
3. In the pawaPay Dashboard, set the **deposit callback URL** to `https://YOUR-DOMAIN/api?action=payments/callback`.
4. When testing is done, switch to `PAWAPAY_ENV=production` with the production token.

The sale is saved only after pawaPay reports the payment as `COMPLETED`, re-checked with pawaPay rather than trusted from the callback.
Each payment can be linked to one sale, and its amount must equal the sale total.
For a local demo, `PAYMENT_DRIVER=fake` with `APP_ENV=local` completes a payment after about 8 seconds; numbers ending in `000` fail.

## Security behaviour

- **Database access:** every table has row level security turned on with no policies, and Supabase's `anon`/`authenticated` roles have no access. Only this server, using `DATABASE_URL`, can read the data. Do not put the database password or the Supabase service key in browser code.
- **Passwords:** bcrypt, never returned by the API. Hashes from the PHP version keep working.
- **Sessions:** stored in the database (only a hash of the cookie token), HttpOnly, SameSite=Strict cookies, and a CSRF token on every write. They expire after the configured idle time; a password reset signs the user out everywhere.
- **Two-step verification:** authenticator app (TOTP), SMS or email under **Security**. Authenticator secrets are encrypted with `APP_KEY`, and a code cannot be used twice.
- **Account lockout:** 3 wrong passwords in a row lock the account for 15 minutes, checked on the server (even the correct password is refused while locked). The user and IT are emailed; IT can unlock under **System Users**, and a password reset also unlocks. A successful sign-in resets the count.
- **Sign-in throttling:** per IP address and per username + IP. The client IP is read from `x-forwarded-for`, so run the app behind a proxy that sets it (Vercel, nginx, Caddy).
- **Server-side checks on data:** uploaded photos and PDFs are verified; staff cannot change their own name or username, approve their own stock requests, or change past sales; every sale must match the seller's stock prices and reduce that stock.
- **HTTP headers:** Content-Security-Policy and the other security headers, set in `next.config.ts`.

Keep database dumps out of git. They contain staff personal data and password hashes.
