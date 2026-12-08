<?php

namespace App\Console\Commands;

use App\Models\AuditLog;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\File;
use Symfony\Component\Process\Process;
use ZipArchive;

class ClinicBackupCommand extends Command
{
    protected $signature = 'clinic:backup
        {--keep=14 : Number of days of backups to retain}
        {--skip-dump : Skip mysqldump (useful in CI/test runs)}';

    protected $description = 'Back up the MariaDB database and private patient files with retention pruning.';

    public function handle(): int
    {
        $timestamp = now()->format('Ymd_His');
        $backupRoot = storage_path('app/private/backups');
        $targetDir = "{$backupRoot}/{$timestamp}";

        File::ensureDirectoryExists($targetDir);

        $manifest = [
            'timestamp' => now()->toIso8601String(),
            'database' => config('database.connections.' . config('database.default') . '.database'),
            'db_dump_file' => null,
            'files_archive' => null,
        ];

        // 1. Database dump via mariadb-dump / mysqldump
        if (! $this->option('skip-dump')) {
            $connection = config('database.connections.' . config('database.default'));
            $dumpFile = "{$targetDir}/database.sql";
            $binary = $this->findDumpBinary();

            if ($binary) {
                $args = [
                    $binary,
                    '--single-transaction',
                    '--quick',
                    '--host=' . ($connection['host'] ?? '127.0.0.1'),
                    '--port=' . ($connection['port'] ?? 3306),
                    '--user=' . ($connection['username'] ?? 'root'),
                    $connection['database'],
                ];

                $env = [];
                if (! empty($connection['password'])) {
                    $env['MYSQL_PWD'] = $connection['password'];
                }

                $process = new Process($args, null, $env);
                $process->setTimeout(300);
                $process->run();

                if ($process->isSuccessful()) {
                    File::put($dumpFile, $process->getOutput());
                    $manifest['db_dump_file'] = 'database.sql';
                    $this->info("Database dumped to {$dumpFile}");
                } else {
                    $this->warn('Database dump command failed: ' . trim($process->getErrorOutput()));
                }
            } else {
                $this->warn('mariadb-dump / mysqldump binary not found on PATH; skipping SQL dump.');
            }
        }

        // 2. Archive private patient files if present
        $filesDir = storage_path('app/private/patient_files');
        if (File::isDirectory($filesDir) && class_exists(ZipArchive::class)) {
            $zipPath = "{$targetDir}/patient_files.zip";
            $zip = new ZipArchive;
            if ($zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE) === true) {
                foreach (File::allFiles($filesDir) as $file) {
                    $relative = str_replace($filesDir . DIRECTORY_SEPARATOR, '', $file->getRealPath());
                    $zip->addFile($file->getRealPath(), $relative);
                }
                $zip->close();
                $manifest['files_archive'] = 'patient_files.zip';
            }
        }

        File::put("{$targetDir}/manifest.json", json_encode($manifest, JSON_PRETTY_PRINT));

        // 3. Prune backups older than --keep days
        $keepDays = max(1, (int) $this->option('keep'));
        $cutoff = now()->subDays($keepDays)->getTimestamp();
        $pruned = 0;

        foreach (File::directories($backupRoot) as $dir) {
            if ($dir === $targetDir) {
                continue;
            }
            if (filemtime($dir) < $cutoff) {
                File::deleteDirectory($dir);
                $pruned++;
            }
        }

        AuditLog::record(
            action: 'backup_created',
            auditableType: 'System',
            auditableId: 0,
            newValues: [
                'directory' => $timestamp,
                'db_dump' => $manifest['db_dump_file'] !== null,
                'files_archive' => $manifest['files_archive'] !== null,
                'pruned_old_backups' => $pruned,
            ]
        );

        $this->info("Backup completed: {$targetDir} (pruned {$pruned} expired backups).");

        return self::SUCCESS;
    }

    private function findDumpBinary(): ?string
    {
        foreach (['mariadb-dump', 'mysqldump', 'C:\\xampp\\mysql\\bin\\mysqldump.exe'] as $candidate) {
            if (str_contains($candidate, '\\') && file_exists($candidate)) {
                return $candidate;
            }
            $check = new Process(['where', $candidate]);
            $check->run();
            if ($check->isSuccessful()) {
                return $candidate;
            }
        }

        return null;
    }
}
