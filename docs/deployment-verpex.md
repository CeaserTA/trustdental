# Trust Dental — Verpex Shared Hosting Deployment Guide

This guide deploys the Trust Dental Record System (React SPA + Laravel 12 API + MariaDB) on Verpex cPanel shared hosting.

## 1. Directory Layout on Verpex
Keep Laravel and all private patient files **outside** `public_html`:

```text
/home/<cpanel_user>/
├── trustdental/
│   └── backend/            # Full Laravel app (.env, app/, storage/app/private/, vendor/)
└── public_html/            # Web root served over HTTPS (e.g. app.trustdental.ug)
    ├── index.html          # Built React SPA from frontend/dist/
    ├── assets/             # Built JS/CSS bundles from frontend/dist/assets/
    ├── api/                # Symlink or entry pointing to ~/trustdental/backend/public/index.php
    └── .htaccess           # SPA routing + API rewrite + security rules
```

## 2. Build Frontend Locally (or in CI)
Set production env values in `frontend/.env.production`:
```env
VITE_API_BASE_URL=https://app.trustdental.ug/api/v1
VITE_MOCKED_MODULES=
```
Then build:
```bash
cd frontend
npm ci
npm run build
```
Upload everything inside `frontend/dist/` to `public_html/`.

## 3. Deploy Laravel Backend (`~/trustdental/backend`)
1. Upload `backend/` (excluding local `.env`, `node_modules`, and `storage/app/private/backups/*`) to `~/trustdental/backend`.
2. Install production Composer dependencies:
   ```bash
   cd ~/trustdental/backend
   composer install --no-dev --optimize-autoloader
   ```
3. Create `~/trustdental/backend/.env` from `.env.example` with production values:
   - `APP_ENV=production`
   - `APP_DEBUG=false`
   - `APP_URL=https://app.trustdental.ug`
   - `APP_TIMEZONE=Africa/Kampala`
   - `DB_CONNECTION=mariadb`, `DB_HOST=127.0.0.1`, `DB_DATABASE=<cpanel_db>`, `DB_USERNAME=<cpanel_user>`, `DB_PASSWORD=<strong_password>`
   - `QUEUE_CONNECTION=database`
   - `SESSION_DRIVER=database`, `SESSION_SECURE_COOKIE=true`, `SESSION_DOMAIN=app.trustdental.ug`
   - `SANCTUM_STATEFUL_DOMAINS=app.trustdental.ug`
   - `FRONTEND_URL=https://app.trustdental.ug`
4. Generate `APP_KEY` (only on first install — **back up `APP_KEY` immediately** because patient `national_id` values are encrypted with it):
   ```bash
   php artisan key:generate
   ```
5. Run migrations and the **production-only** seeder (creates initial Admin + base settings/services, zero demo patients):
   ```bash
   php artisan migrate --force
   php artisan db:seed --class=ProductionSeeder --force
   ```
6. Cache config, routes, and views:
   ```bash
   php artisan config:cache
   php artisan route:cache
   php artisan view:cache
   ```

## 4. `public_html/.htaccess` (SPA + Laravel API Routing)
```apache
<IfModule mod_rewrite.c>
    RewriteEngine On

    # Force HTTPS
    RewriteCond %{HTTPS} !=on
    RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]

    # Route /api/* and /sanctum/* to Laravel
    RewriteRule ^(api|sanctum)(/.*)?$ api/index.php [L,QSA]

    # Serve existing static files directly
    RewriteCond %{REQUEST_FILENAME} -f [OR]
    RewriteCond %{REQUEST_FILENAME} -d
    RewriteRule ^ - [L]

    # React Router SPA fallback
    RewriteRule ^ index.html [L]
</IfModule>
```
Create `public_html/api/index.php` requiring `/home/<cpanel_user>/trustdental/backend/public/index.php` (or point a dedicated `api.trustdental.ug` subdomain directly to `~/trustdental/backend/public`).

## 5. Single Verpex Cron Job (Scheduler + Queue + Nightly Backups)
In cPanel → **Cron Jobs**, add one job running every minute:
```cron
* * * * * cd /home/<cpanel_user>/trustdental/backend && /usr/local/bin/php artisan schedule:run >> /dev/null 2>&1
```
This single cron automatically runs:
- Database queue processing (`queue:work --stop-when-empty --max-time=50`) every minute.
- Automated SMS reminders & follow-ups (Phase 16).
- Nightly MariaDB + private files backup (`clinic:backup --keep=14`) at `02:00 EAT`.

## 6. Zero-Downtime Update Checklist
1. Run `php artisan clinic:backup` before deploying.
2. Put app in maintenance mode: `php artisan down`.
3. Upload new `frontend/dist/*` to `public_html/` and updated `backend/` code.
4. Run `composer install --no-dev --optimize-autoloader`, `php artisan migrate --force`, and rebuild caches (`config:cache`, `route:cache`, `view:cache`).
5. Bring app online: `php artisan up` and verify `/api/v1/auth/me`, login, patient search, and invoice PDF generation.
