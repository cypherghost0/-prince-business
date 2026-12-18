# PHP and MySQL backend

The app is served through PHP and uses MySQL for authentication and shared application data. Do not open `bar.html` as a `file://` URL; PHP must serve it so the browser can call the API.

## Local setup

1. Install PHP 8.1+ with PDO MySQL enabled, and MySQL 8+.
2. Run `backend/schema.sql` in MySQL Workbench or phpMyAdmin.
3. Configure `DB_HOST`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` in the PHP web-server environment. The local defaults are `127.0.0.1`, `prince_business`, `root`, and an empty password; use a dedicated MySQL account in production.
4. Serve the project root using Apache/PHP (for example, put the project under XAMPP's `htdocs`) or run `php -S 127.0.0.1:8000` from the project root.
5. Visit `/backend/setup.php` once to create the initial IT System Manager account. The setup page disables itself after the first account is created.
6. Open `/bar.html`, sign in, and use the IT account to create the business owner and other staff accounts.

When upgrading an existing database, run the updated `backend/schema.sql` once to create the account-registration and password-reset request tables. Applicants can sign up from the sign-in page using the same profile information required for account creation. Applicants cannot select their role; IT assigns it during approval. Requests stay pending until an IT System Manager approves or rejects them, and passwords are stored as hashes. Locked users can submit a password-reset request from the sign-in page; the request does not change the password until IT resets it.

## Backend behavior

- Passwords are stored using PHP's `password_hash()` and checked with `password_verify()`. They are never returned by the API or stored in app-state JSON.
- PHP sessions use HttpOnly, SameSite cookies, CSRF tokens, a three-minute inactivity timeout, and account lockout after repeated failed sign-in attempts.
- IT manages user creation, registration-request approval/rejection, password-reset request review, deletion, and password resets. Registration requests cannot sign in before approval. Protected IT and owner accounts cannot be deleted.
- Application collections are persisted in the MySQL `app_state` table as versioned JSON snapshots to support the existing app modules without changing their UI flows. The API scopes sensitive collections by role, checks write permissions, and detects concurrent edits. User accounts and password hashes are stored separately in `users`.
- Agency Banking and Airtel Money Shop stock requests are reviewed by the Business Owner; other shop requests remain in the Stock Manager queue.
- Legacy data previously saved only in browser local storage is not automatically imported. Make a secure backup before deploying this backend.

Keep the database and PHP error logs private. Use HTTPS and a dedicated database user before exposing this app outside a trusted local network.
