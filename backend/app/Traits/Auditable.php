<?php

namespace App\Traits;

use App\Models\AuditLog;
use Illuminate\Database\Eloquent\Model;

trait Auditable
{
    protected static array $auditExcludedAttributes = [
        'password',
        'remember_token',
        'updated_at',
        'created_at',
    ];

    public static function bootAuditable(): void
    {
        static::created(function (Model $model): void {
            AuditLog::record(
                action: 'created',
                auditableType: class_basename($model),
                auditableId: $model->getKey(),
                oldValues: null,
                newValues: self::filterAuditValues($model->getAttributes()),
                isFinancial: self::isFinancialModel($model),
            );
        });

        static::updated(function (Model $model): void {
            $dirty = self::filterAuditValues($model->getChanges());
            if (empty($dirty)) {
                return;
            }
            $old = [];
            foreach (array_keys($dirty) as $key) {
                $old[$key] = $model->getOriginal($key);
            }

            AuditLog::record(
                action: 'updated',
                auditableType: class_basename($model),
                auditableId: $model->getKey(),
                oldValues: $old,
                newValues: $dirty,
                isFinancial: self::isFinancialModel($model),
            );
        });

        static::deleted(function (Model $model): void {
            AuditLog::record(
                action: 'deleted',
                auditableType: class_basename($model),
                auditableId: $model->getKey(),
                oldValues: self::filterAuditValues($model->getOriginal()),
                newValues: null,
                isFinancial: self::isFinancialModel($model),
            );
        });
    }

    protected static function filterAuditValues(array $values): array
    {
        return array_diff_key($values, array_flip(self::$auditExcludedAttributes));
    }

    protected static function isFinancialModel(Model $model): bool
    {
        return in_array(class_basename($model), ['Invoice', 'Payment', 'Expense', 'ExpenseCategory'], true);
    }
}
