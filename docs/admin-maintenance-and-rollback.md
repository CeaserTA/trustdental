# Trust Dental — Admin Maintenance, SMS Provider Swap & Rollback Plan

## 1. Routine Maintenance
- **Backups:** Verify nightly backups exist in `backend/storage/app/private/backups/` and are copied off-server (see [backup-and-restore.md](backup-and-restore.md)). Test a restore to a staging database once per quarter.
- **Scheduler Health:** Confirm the Verpex cPanel cron (`* * * * * cd ~/trustdental/backend && php artisan schedule:run >> /dev/null 2>&1`) is active.
- **Failed Queue Jobs:** Inspect failed jobs with `php artisan queue:failed` and retry with `php artisan queue:retry all` after resolving transient issues.
- **Staff Offboarding:** Always **deactivate** rather than delete staff accounts so historical visits, invoices, and audit trails remain intact.

## 2. Connecting a Live Uganda SMS Provider (Africa's Talking / EgoSMS)
The SMS engine is decoupled behind `App\Contracts\SmsProvider` (currently bound to `FakeSmsProvider` in `backend/app/Providers/AppServiceProvider.php`):
1. Implement `App\Services\Sms\AfricasTalkingSmsProvider` (or `EgoSmsProvider`) implementing `App\Contracts\SmsProvider::send(string $phone, string $body): array`.
2. Add provider credentials (`SMS_PROVIDER`, `SMS_API_KEY`, `SMS_USERNAME`, `SMS_SENDER_ID`) to `backend/.env` (never commit secrets).
3. Update the binding in `AppServiceProvider::register()` to resolve the live provider when `config('services.sms.driver') !== 'fake'`.
4. Test with a real Ugandan phone number (`+256 7XX ...`) before enabling automated reminders.

## 3. Rollback Plan (If a Deployment Fails)
1. **Immediate Maintenance Mode:**
   ```bash
   cd ~/trustdental/backend && php artisan down
   ```
2. **Revert Code & Frontend Assets:**
   - Restore the previous release directory or checkout the previous git tag (`git checkout v1.0`).
   - Restore the previous `public_html/` static bundle (`frontend/dist/`).
3. **Revert Database (Only if a Migration Ran):**
   - Prefer restoring the pre-deployment backup taken right before deploy:
     ```bash
     mysql -u <db_user> -p <db_name> < storage/app/private/backups/<PRE_DEPLOY_TIMESTAMP>/database.sql
     ```
   - Or roll back the latest migration batch if no data was altered: `php artisan migrate:rollback --step=1 --force`.
4. **Clear Caches & Resume:**
   ```bash
   php artisan config:cache && php artisan route:cache && php artisan view:cache && php artisan up
   ```
5. **Post-Rollback Smoke Test:** Sign in as Admin, open a patient record, verify an appointment, and download an invoice PDF.
