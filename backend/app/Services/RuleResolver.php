<?php

namespace App\Services;

use App\Models\InsuranceProvider;
use App\Models\InsurerServiceRule;
use App\Models\Service;

/**
 * Single source of truth for resolving an insurer's coverage and pre-authorization rule for a service.
 *
 * Precedence:
 * 1. Exact service rule (provider + service_id)
 * 2. Category rule (provider + service_id IS NULL + matching category)
 * 3. Default (covered, requires_preauth = false)
 */
class RuleResolver
{
    /**
     * @return array{
     *   insurance_provider_id: int,
     *   service_id: int,
     *   service_name: string,
     *   service_category: string,
     *   coverage: string,
     *   requires_preauth: bool,
     *   source: 'service'|'category'|'default',
     *   rule_id: ?int,
     *   notes: ?string
     * }
     */
    public function resolve(InsuranceProvider|int $provider, Service|int $service): array
    {
        $providerId = $provider instanceof InsuranceProvider ? (int) $provider->id : (int) $provider;
        $serviceModel = $service instanceof Service ? $service : Service::findOrFail($service);

        $serviceRule = InsurerServiceRule::query()
            ->where('insurance_provider_id', $providerId)
            ->where('service_id', $serviceModel->id)
            ->first();

        if ($serviceRule) {
            return $this->formatResult($providerId, $serviceModel, $serviceRule, 'service');
        }

        $category = trim((string) $serviceModel->category);
        if ($category !== '') {
            $categoryRule = InsurerServiceRule::query()
                ->where('insurance_provider_id', $providerId)
                ->whereNull('service_id')
                ->whereRaw('LOWER(category) = ?', [mb_strtolower($category)])
                ->first();

            if ($categoryRule) {
                return $this->formatResult($providerId, $serviceModel, $categoryRule, 'category');
            }
        }

        return $this->formatResult($providerId, $serviceModel, null, 'default');
    }

    private function formatResult(
        int $providerId,
        Service $service,
        ?InsurerServiceRule $rule,
        string $source
    ): array {
        return [
            'insurance_provider_id' => $providerId,
            'service_id' => (int) $service->id,
            'service_name' => $service->name,
            'service_category' => $service->category,
            'coverage' => $rule ? $rule->coverage : InsurerServiceRule::COVERAGE_COVERED,
            'requires_preauth' => $rule ? (bool) $rule->requires_preauth : false,
            'source' => $source,
            'rule_id' => $rule?->id,
            'notes' => $rule?->notes,
        ];
    }
}
