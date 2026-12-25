import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, X } from "lucide-react";
import {
  billingApi,
  clinicalApi,
  type InsuranceProvider,
  type InsurerRuleCoverage,
} from "@/api";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { insuranceKeys } from "@/lib/insurance-keys";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";

export interface ProviderRulesPanelProps {
  provider: InsuranceProvider;
  canManage: boolean;
  onClose: () => void;
}

export function ProviderRulesPanel({
  provider,
  canManage,
  onClose,
}: ProviderRulesPanelProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [targetType, setTargetType] = React.useState<"category" | "service">("category");
  const [category, setCategory] = React.useState("");
  const [serviceId, setServiceId] = React.useState("");
  const [coverage, setCoverage] = React.useState<InsurerRuleCoverage>("covered");
  const [requiresPreauth, setRequiresPreauth] = React.useState(false);
  const [notes, setNotes] = React.useState("");

  const rulesQuery = useQuery({
    queryKey: insuranceKeys.providerRules(provider.id),
    queryFn: () => billingApi.listProviderRules(provider.id),
  });

  const servicesQuery = useQuery({
    queryKey: ["services"],
    queryFn: () => clinicalApi.listServices(),
    enabled: canManage,
  });

  const services = servicesQuery.data?.data ?? [];
  const categories = React.useMemo(() => {
    const set = new Set<string>();
    for (const s of services) {
      if (s.category) set.add(s.category);
    }
    return [...set].sort();
  }, [services]);

  const addRuleMutation = useMutation({
    mutationFn: () =>
      billingApi.createProviderRule(provider.id, {
        service_id: targetType === "service" ? Number(serviceId) : null,
        category: targetType === "category" ? category.trim() : null,
        coverage,
        requires_preauth: requiresPreauth,
        notes: notes.trim() || null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: insuranceKeys.providerRules(provider.id) });
      queryClient.invalidateQueries({ queryKey: insuranceKeys.providers() });
      toast({ variant: "success", title: "Service rule added" });
      setCategory("");
      setServiceId("");
      setCoverage("covered");
      setRequiresPreauth(false);
      setNotes("");
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not add service rule",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const deleteRuleMutation = useMutation({
    mutationFn: (ruleId: number) => billingApi.deleteProviderRule(provider.id, ruleId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: insuranceKeys.providerRules(provider.id) });
      queryClient.invalidateQueries({ queryKey: insuranceKeys.providers() });
      toast({ variant: "info", title: "Service rule removed" });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not remove rule",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const rules = rulesQuery.data?.data ?? [];
  const canAdd =
    !addRuleMutation.isPending &&
    (targetType === "category" ? category.trim().length > 0 : serviceId !== "");

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-sm">
        <div className="flex flex-col gap-0.5">
          <CardTitle>Service rules — {provider.name}</CardTitle>
          <p className="font-caption text-caption text-text-secondary">
            Specific service rules take precedence over category rules. Services with no matching rule default to Covered with no pre-authorization.
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label="Close service rules">
          <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>Close</span>
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-lg">
        {rulesQuery.isLoading ? (
          <p className="font-body text-body-md text-text-secondary">Loading service rules...</p>
        ) : rules.length === 0 ? (
          <div className="rounded border border-border bg-surface-subtle/50 p-lg text-center">
            <p className="font-body text-body-medium text-text-primary">No custom service rules yet</p>
            <p className="mt-xs font-caption text-caption text-text-secondary">
              By default, all services are covered with no pre-authorization required. Add a rule below to exclude a category/service or require pre-authorization.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded border border-border">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border bg-surface-subtle">
                  <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Applies to</th>
                  <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Coverage</th>
                  <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Pre-auth</th>
                  <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Notes</th>
                  {canManage ? (
                    <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">
                      Action
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rules.map((rule) => (
                  <tr key={rule.id}>
                    <td className="px-md py-sm font-body text-body-medium text-text-primary">
                      {rule.service_id ? (
                        <span>
                          <Badge variant="neutral" className="mr-xs">Service</Badge>
                          {rule.service_name ?? `Service #${rule.service_id}`}
                          {rule.service_code ? ` (${rule.service_code})` : ""}
                        </span>
                      ) : (
                        <span>
                          <Badge variant="neutral" className="mr-xs">Category</Badge>
                          {rule.category}
                        </span>
                      )}
                    </td>
                    <td className="px-md py-sm">
                      <Badge variant={rule.coverage === "excluded" ? "overdue" : "paid"}>
                        {rule.coverage === "excluded" ? "Excluded" : "Covered"}
                      </Badge>
                    </td>
                    <td className="px-md py-sm">
                      <Badge variant={rule.requires_preauth ? "pending" : "neutral"}>
                        {rule.requires_preauth ? "Required" : "Not required"}
                      </Badge>
                    </td>
                    <td className="px-md py-sm font-body text-body-md text-text-secondary">
                      {rule.notes || "—"}
                    </td>
                    {canManage ? (
                      <td className="px-md py-sm text-right">
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={deleteRuleMutation.isPending}
                          onClick={() => deleteRuleMutation.mutate(rule.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>Remove</span>
                        </Button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {canManage ? (
          <div className="flex flex-col gap-md rounded border border-border bg-background p-md">
            <h4 className="font-label text-label-lg text-text-primary">Add service rule</h4>
            <div className="grid grid-cols-1 gap-md sm:grid-cols-3">
              <FormField label="Rule scope" htmlFor="isr-scope">
                <Select
                  value={targetType}
                  onValueChange={(v) => {
                    setTargetType(v as "category" | "service");
                    setCategory("");
                    setServiceId("");
                  }}
                >
                  <SelectTrigger id="isr-scope">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="category">Service category</SelectItem>
                    <SelectItem value="service">Specific service</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>

              {targetType === "category" ? (
                <FormField label="Category" htmlFor="isr-category" required>
                  {categories.length > 0 ? (
                    <Select value={category} onValueChange={setCategory}>
                      <SelectTrigger id="isr-category">
                        <SelectValue placeholder="Choose category" />
                      </SelectTrigger>
                      <SelectContent>
                        {categories.map((cat) => (
                          <SelectItem key={cat} value={cat}>
                            {cat}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id="isr-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      placeholder="e.g. Prosthodontics"
                    />
                  )}
                </FormField>
              ) : (
                <FormField label="Specific service" htmlFor="isr-service" required>
                  <Select value={serviceId} onValueChange={setServiceId}>
                    <SelectTrigger id="isr-service">
                      <SelectValue placeholder="Choose service" />
                    </SelectTrigger>
                    <SelectContent>
                      {services.map((s) => (
                        <SelectItem key={s.id} value={String(s.id)}>
                          {s.name} ({s.code})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
              )}

              <FormField label="Coverage" htmlFor="isr-coverage" required>
                <Select
                  value={coverage}
                  onValueChange={(v) => setCoverage(v as InsurerRuleCoverage)}
                >
                  <SelectTrigger id="isr-coverage">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="covered">Covered</SelectItem>
                    <SelectItem value="excluded">Excluded</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
            </div>

            <div className="grid grid-cols-1 gap-md sm:grid-cols-2 sm:items-end">
              <FormField label="Notes (optional)" htmlFor="isr-notes">
                <Input
                  id="isr-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Submit X-ray before crown work"
                />
              </FormField>
              <div className="flex flex-wrap items-center justify-between gap-md">
                <label className="inline-flex cursor-pointer items-center gap-sm font-body text-body-md text-text-primary">
                  <input
                    type="checkbox"
                    checked={requiresPreauth}
                    onChange={(e) => setRequiresPreauth(e.target.checked)}
                  />
                  <span>Pre-authorization required</span>
                </label>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={!canAdd}
                  onClick={() => addRuleMutation.mutate()}
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>{addRuleMutation.isPending ? "Adding..." : "Add rule"}</span>
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
