/**
 * Single React Query key factory for all insurance queries so provider,
 * service rule, and patient policy mutations invalidate every screen cleanly.
 */
export const insuranceKeys = {
  all: ["insurance"] as const,
  providers: () => [...insuranceKeys.all, "providers"] as const,
  providerRules: (providerId: number) =>
    [...insuranceKeys.all, "providers", providerId, "rules"] as const,
  patientPolicies: (patientId: number) =>
    [...insuranceKeys.all, "patient", patientId] as const,
};
