# Trust Dental — Verpex cPanel Hosting & GitHub Actions CI/CD Guide

This system deploys **automatically from GitHub** to Verpex cPanel via SSH + `rsync` whenever code is pushed to `main` (and only after all frontend + MariaDB backend tests pass).

- **CI workflow:** `.github/workflows/ci.yml`
- **Auto-Deploy workflow:** `.github/workflows/deploy.yml`
- **Verpex web-root bridge:** `deploy/verpex/.htaccess` and `deploy/verpex/api/index.php`

---

## One-Time Setup Checklist (Do Once Before First Push)

### Step 1 — Create MariaDB Database in Verpex cPanel
1. In cPanel, open **Manage My Databases** (or **MySQL® Databases**).
2. Create a database (e.g. `<cpanel_user>_trustdental`).
3. Create a database user with a strong password and assign **All Privileges** to the database.
4. In cPanel → **MultiPHP Manager**, ensure your domain is set to **PHP 8.2 or 8.3**.

### Step 2 — Generate a Dedicated Deploy SSH Key & Authorize It in cPanel
On your local machine (PowerShell or Git Bash), generate an Ed25519 key with **no passphrase** (for GitHub Actions):
```bash
ssh-keygen -t ed25519 -C "github-actions-trustdental" -f ~/.ssh/verpex_trustdental -N ""
```
1. Copy the **public** key (`~/.ssh/verpex_trustdental.pub`).
2. In Verpex cPanel → **SSH Access** → **Manage SSH Keys** → **Import Key** → paste the public key → click **Manage** → click **Authorize**.
3. Note your Verpex SSH details from cPanel (**Server Information** / **Terminal**):
   - Hostname (e.g. `server123.verpex.com` or your domain)
   - Port (Verpex commonly uses `22` or a custom port like `2222` — verify in Verpex dashboard)
   - Username (your cPanel username)

### Step 3 — Create the One-Time Production `.env` on Verpex
In cPanel → **Terminal** (or SSH), create the backend directory and `.env`:
```bash
mkdir -p ~/trustdental/backend
nano ~/trustdental/backend/.env
```
Paste and fill in your real values:
```env
APP_NAME="Trust Dental"
APP_ENV=production
APP_KEY=
APP_DEBUG=false
APP_TIMEZONE=Africa/Kampala
APP_URL=https://trustdental.dsmpride.com

DB_CONNECTION=mariadb
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=YOUR_CPANEL_DB_NAME
DB_USERNAME=YOUR_CPANEL_DB_USER
DB_PASSWORD=YOUR_CPANEL_DB_PASSWORD

SESSION_DRIVER=database
SESSION_LIFETIME=120
SESSION_ENCRYPT=false
SESSION_PATH=/
SESSION_DOMAIN=trustdental.dsmpride.com
SESSION_SECURE_COOKIE=true

QUEUE_CONNECTION=database
CACHE_STORE=database

SANCTUM_STATEFUL_DOMAINS=trustdental.dsmpride.com
CORS_ALLOWED_ORIGINS=https://trustdental.dsmpride.com
FRONTEND_URL=https://trustdental.dsmpride.com

SEED_ADMIN_NAME="Clinic Administrator"
SEED_ADMIN_EMAIL=admin@trustdental.ug
SEED_ADMIN_PASSWORD=SetAStrongInitialPassword!
```
> **Important:** After the first deploy runs, generate `APP_KEY` once and seed initial Admin + clinic defaults once (see Step 6 below). **Back up `APP_KEY` immediately** because patient `national_id` values are encrypted with it.

### Step 4 — Add GitHub Secrets & Variables
In your GitHub repository, go to **Settings → Secrets and variables → Actions**:

**Secrets** (under the **Secrets** tab):
| Secret | Value |
| --- | --- |
| `SSH_HOST` | Your Verpex server hostname or IP |
| `SSH_PORT` | Your Verpex SSH port (e.g. `22` or `2222`) |
| `SSH_USER` | Your Verpex cPanel username |
| `SSH_PRIVATE_KEY` | Full contents of `~/.ssh/verpex_trustdental` (private key) |

**Variables** (under the **Variables** tab):
| Variable | Value |
| --- | --- |
| `APP_DOMAIN` | `trustdental.dsmpride.com` *(default in workflow)* |
| `CPANEL_DOCROOT` | Exact document root shown in cPanel → **Domains** for `trustdental.dsmpride.com` (typically `~/trustdental.dsmpride.com` or `~/public_html/trustdental.dsmpride.com`) |
| `PHP_BIN` *(optional)* | PHP 8.2/8.3 CLI path if default `php` is older (e.g. `/usr/local/bin/ea-php83`; check with `which php` / `php -v` in cPanel Terminal) |

### Step 5 — Add the Single cPanel Cron Job
In cPanel → **Cron Jobs**, add **one** job running every minute (`* * * * *`):
```cron
* * * * * cd /home/<cpanel_user>/trustdental/backend && /usr/local/bin/php artisan schedule:run >> /dev/null 2>&1
```
*(Use your PHP 8.2/8.3 CLI path if different from `/usr/local/bin/php`.)*

This single cron runs:
- Database queue worker (`queue:work --stop-when-empty --max-time=50`) every minute
- Hourly SMS appointment & payment reminders (`clinic:send-sms-reminders`)
- Nightly 02:00 EAT MariaDB + private files backup (`clinic:backup --keep=14`)

### Step 6 — First Push & Initial One-Time Seed
1. Push your `main` branch to GitHub — **Deploy to Verpex cPanel** will run automatically, verify all tests, build React + Laravel, and sync files to Verpex.
2. On the **very first deploy**, generate `APP_KEY` and run `ProductionSeeder` once via cPanel Terminal:
   ```bash
   cd ~/trustdental/backend
   php artisan key:generate --force
   php artisan migrate --force
   php artisan db:seed --class=ProductionSeeder --force
   php artisan config:cache && php artisan route:cache && php artisan view:cache
   ```
3. Every future `git push origin main` will automatically test, back up, deploy, migrate, clear/rebuild caches, and smoke-test `/api/v1/auth/me` with zero manual steps.

---

## Directory Layout on Verpex
```text
/home/<cpanel_user>/
├── trustdental/
│   └── backend/            # Full Laravel app (.env, app/, storage/app/private/, vendor/)
└── <CPANEL_DOCROOT>/       # e.g. public_html/ or app.trustdental.ug/
    ├── index.html          # Built React SPA
    ├── assets/             # Built JS/CSS bundles
    ├── api/index.php       # Bridge booting ~/trustdental/backend
    └── .htaccess           # HTTPS redirect, /api/* -> api/index.php, SPA fallback
```
## Public website on Verpex (W5)

The owner selected the Verpex Node hosting option. The public Node app runs alongside the existing Laravel and staff deployment. The current GitHub Actions workflow deploys the Laravel and staff apps. Set up and publish the website as a separate Node application in cPanel.

1. Confirm the public domain, the HTTPS origin of the existing Laravel API, and the clinic details, public clinician directory, service copy, image rights, privacy notice and consent. Issue a Cloudflare Turnstile widget for the public hostname. [Cloudflare widget setup](https://developers.cloudflare.com/turnstile/get-started/widget-management/)
2. Deploy the existing Laravel API with the W4 migration. Run `php artisan migrate --force` and `php artisan db:seed --class=WebsiteContentSeeder --force` from the production backend. The content seeder fills missing settings and preserves existing edits. Update Laravel's production environment and run `php artisan config:cache`. Keep the existing staff session and CORS configuration. PHP needs outbound HTTPS access and a trusted CA bundle for Turnstile verification.

   | Laravel variable | Value |
   | --- | --- |
   | `PUBLIC_WEBSITE_ORIGIN` | Exact public website origin with HTTPS and no trailing slash |
   | `TURNSTILE_SECRET_KEY` | The production widget's secret |
   | `WEBSITE_REVALIDATION_URL` | Public HTTPS website origin followed by `/api/revalidate` |
   | `WEBSITE_REVALIDATION_SECRET` | A strong random secret shared with Next.js |

3. In cPanel, create the Node app with a supported Node.js LTS version that meets `website/package.json`, the public domain as the application URL and `app.cjs` as the startup file. Copy the contents of `website/` into the application root. Run `npm ci` and `npm run build` in the Node app environment with the settings below. Use cPanel to restart the app after the build. Ensure the app can write its Next.js cache. [Verpex Node app setup](https://kb.verpex.com/docs/how-to-setup-nodejs-app-in-cpanel)

   | Next.js variable | Value |
   | --- | --- |
   | `SITE_URL` | Public website HTTPS origin |
   | `PUBLIC_API_ORIGIN` | Laravel HTTPS origin without the API path |
   | `STAFF_APP_ORIGIN` | Optional staff frontend HTTPS origin. Defaults to the production API origin |
   | `TURNSTILE_SITE_KEY` | The production widget's public site key |
   | `WEBSITE_REVALIDATION_SECRET` | Same secret as Laravel |

4. Enable HTTPS on both origins and redirect public HTTP to HTTPS. Check the website's CSP and HSTS, the API's CORS response to the website origin and the absence of session cookies on a public submission. If fronted by a proxy, ensure the existing Laravel deployment recognizes the secure request. Public HTML caching at the CDN should respect the site's one-minute refresh period. [Next.js CDN caching](https://nextjs.org/docs/app/guides/cdn-caching)
5. Make a synthetic booking via the public form with the production Turnstile widget, confirm it in the staff inbox and verify its time in the calendar. Save an approved website change from staff admin and check that it appears on a fresh public request. Use staging to simulate an API outage and verify a warm site still loads. Run Lighthouse and keyboard and mobile checks on the public HTTPS domain, then complete the [local search checklist](../website/README.md#local-search-handoff).

If changes are visible at `/api/v1/public/site` but not on the public page, check the Laravel log for the revalidation result. An HTTP 401 means the Next.js process did not accept Laravel's shared secret. Confirm both runtime values, refresh Laravel's configuration cache and restart the Verpex Node app after changes. An HTTP 404 can indicate that the revalidation URL points to the staff domain or the wrong path.
