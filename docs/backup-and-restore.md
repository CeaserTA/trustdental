# Trust Dental — Backup & Restore Procedure

## Automated Daily Backups
- Scheduled daily at **02:00 EAT** via Laravel's scheduler (`backend/routes/console.php`):
  ```bash
  php artisan clinic:backup --keep=14
  ```
- Each run creates a timestamped directory under `backend/storage/app/private/backups/YYYYMMDD_HHMMSS/` containing:
  - `database.sql` — consistent MariaDB dump (`--single-transaction --quick`).
  - `patient_files.zip` — compressed archive of all private patient X-rays, photos, consents, and documents.
  - `manifest.json` — timestamp, database name, and archive inventory.
- Backups older than 14 days are automatically pruned, and every backup run is logged to `audit_logs` (`action = backup_created`).

## Off-Site Copy
- Configure a nightly cPanel/Verpex cron or rsync/S3 job to copy `storage/app/private/backups/` off-server and verify once per month.
- **Never** lose `APP_KEY` from `backend/.env`: patient `national_id` values are encrypted at rest with `APP_KEY`. Store a printed/vaulted copy of `APP_KEY` alongside off-site backups.

## Restore Procedure (Tested Checklist)
1. Put the app in maintenance mode:
   ```bash
   cd backend && php artisan down
   ```
2. Restore the MariaDB dump into a fresh database:
   ```bash
   mysql -u <db_user> -p <db_name> < storage/app/private/backups/<TIMESTAMP>/database.sql
   ```
3. Restore private patient files:
   ```bash
   unzip -o storage/app/private/backups/<TIMESTAMP>/patient_files.zip -d storage/app/private/patient_files/
   ```
4. Verify `APP_KEY` in `.env` matches the key used when the backup was created, clear caches, and bring the app back online:
   ```bash
   php artisan config:clear && php artisan cache:clear && php artisan up
   ```
5. Smoke-test login, a patient record (`national_id` decryption), an X-ray download, and an invoice PDF.
