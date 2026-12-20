# PHP and MySQL backend

The app is served by PHP and stores everything in MySQL or MariaDB. Open `index.php` through the web server; do not open files with a `file://` URL.

## Local setup (XAMPP)

1. Install PHP 8.1+ with the `pdo_mysql`, `openssl`, `curl` and `fileinfo` extensions enabled (they are on by default in XAMPP), and MySQL 8+ or MariaDB 10.4+.
2. Create the database: `CREATE DATABASE prince_business CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
3. Put the project under `htdocs`, or run `php -S 127.0.0.1:8000 router.php` from the project root. The router applies the same file protection as `.htaccess`.
4. Visit `/backend/setup.php` once. It creates `.env` from `.env.example` with a random `APP_KEY`, creates or upgrades the tables, and asks for the first IT System Manager account. It disables itself after that account exists.
5. Open `/index.php`, sign in, and use the IT account to create staff accounts or approve sign-up requests.

Tables are created and upgraded automatically on the first request after an update (`backend/lib/schema.php`). You can also run `php backend/migrate.php`. `backend/schema.sql` is only needed if you prefer to create the tables by hand.

## Configuration (`.env`)

All settings live in `.env` (see `.env.example`). Real environment variables override the file. To keep `.env` outside the web root, set `PRINCE_ENV_FILE` to its path.

| Setting | Purpose |
| --- | --- |
| `APP_ENV` | `local` or `production`. In production the `log` SMS/email drivers and the `fake` payment driver are disabled. |
| `APP_KEY` | Encrypts authenticator-app secrets. If you change it, everyone using an authenticator app must set it up again. |
| `DB_*` | Database connection. Use a dedicated database user in production, not `root`. |
| `SESSION_IDLE_MINUTES` | Minutes of inactivity before sign-out (default 15). |
| `TWO_FACTOR_REQUIRED_ROLES` | For example `IT,OWNER`: these users must set up two-step verification at their next sign-in. |
| `SMS_DRIVER` | `africastalking`, `twilio`, `log` or `none`. |
| `MAIL_DRIVER` | `smtp`, `log` or `none`. |
| `PAYMENT_DRIVER` | `pawapay`, `fake` (local testing) or `none`. |

### SMS

- **Africa's Talking** (covers MTN and Airtel Rwanda): set `AFRICASTALKING_USERNAME` (`sandbox` while testing), `AFRICASTALKING_API_KEY`, and optionally `AFRICASTALKING_SENDER_ID`.
- **Twilio**: set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM` (a phone number or a Messaging Service SID that starts with `MG`).
- Local numbers such as `0788123456` are converted to `250788123456` (`DEFAULT_COUNTRY_CODE`).

### Email

Use `MAIL_DRIVER=smtp` with `SMTP_HOST`, `SMTP_PORT`, `SMTP_ENCRYPTION` (`tls` on port 587, `ssl` on port 465), `SMTP_USERNAME`, `SMTP_PASSWORD` and `MAIL_FROM_ADDRESS`. For Gmail, use an App Password, not the account password.

The IT System Manager can check both channels under **Security → Test SMS and email delivery**.

The app sends these messages, by email and/or SMS, whenever a channel is configured:
- sign-in and setup codes for two-step verification;
- IT alerts when someone signs up or asks for a password reset;
- a notice to the staff member when their account is approved or IT resets their password.

### Mobile money (pawaPay)

1. Create a pawaPay account. Copy the API token from the sandbox Dashboard first; production uses a separate Dashboard and token.
2. Set `PAYMENT_DRIVER=pawapay`, `PAWAPAY_ENV=sandbox` and `PAWAPAY_API_TOKEN`.
3. In the pawaPay Dashboard, set the **deposit callback URL** to `https://YOUR-DOMAIN/backend/api.php?action=payments/callback`.
4. When testing is done, switch to `PAWAPAY_ENV=production` with the production token.

How it works:
- The cashier selects **Mobile Money**, enters the customer's MTN or Airtel number, and the customer approves on their phone with their PIN.
- The sale is saved only after pawaPay reports the payment as `COMPLETED`.
- The server re-checks the status with pawaPay rather than trusting the callback body.
- Each payment can be linked to only one sale, and its amount must equal the sale total.
- Payments that complete after the cashier stopped waiting show as **Not linked — reconcile** under **Mobile Money** (visible to the Owner and IT).

For a quick local demo with no account, `PAYMENT_DRIVER=fake` and `APP_ENV=local` simulate a payment that completes after about 8 seconds. Numbers ending in `000` simulate a failed payment.

## Security behaviour

- **Passwords:** stored with `password_hash()` and upgraded automatically when the algorithm changes. They are never returned by the API.
- **Sessions:** HttpOnly, SameSite=Strict cookies and CSRF tokens on every write, including sign-in. Sessions expire after the configured idle time.
- **Two-step verification:** each user can choose an authenticator app (TOTP), SMS or email under **Security**. Authenticator secrets are encrypted with `APP_KEY`, and a code cannot be used twice. If someone loses their device, IT can turn it off when resetting their password.
- **Sign-in throttling:** limits apply per IP address and per username + IP. Wrong guesses can no longer lock a colleague's account.
- **Server-side checks on data:**
  - Uploaded photos and PDFs are verified.
  - Staff cannot change their own name or username, which identify their records.
  - Staff cannot approve their own stock requests or change past sales.
  - Every new sale must match the prices in the seller's stock and must reduce that stock.
- **HTTP headers:** a Content-Security-Policy and the other security headers are sent on every page.
- **Protected files:** `.htaccess` (Apache) and `router.php` (built-in server) block `.env`, SQL dumps, archives and the backend library folder.

Keep database dumps out of the web root and out of git. They contain staff personal data and password hashes. Use HTTPS before exposing the app beyond a trusted local network.
