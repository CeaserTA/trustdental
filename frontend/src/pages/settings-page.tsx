import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Save } from "lucide-react";
import { hasAnyMockedModule, settingsApi, smsAdminApi, type AuditLogEntry, type ClinicSettings } from "@/api";
import { websiteAdminApi, websiteAdminEnabled } from "@/api/website-admin";
import { formatDateTime } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { SearchInput } from "@/components/ui/search-input";
import { DataTable, type TableColumn } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { SettingsEditor } from "@/components/website/settings-editor";

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [tab, setTab] = React.useState("clinic");
  const [auditSearch, setAuditSearch] = React.useState("");
  const [confirmResetOpen, setConfirmResetOpen] = React.useState(false);
  const showOpeningHours = websiteAdminEnabled();

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => settingsApi.get(),
  });

  const auditQuery = useQuery({
    queryKey: ["audit-logs", auditSearch],
    queryFn: () => smsAdminApi.listAuditLogs({ search: auditSearch.trim() || undefined }),
    enabled: tab === "audit",
  });
  const websiteSettings = useQuery({
    queryKey: ["website", "settings"],
    queryFn: websiteAdminApi.settings,
    enabled: tab === "clinic" && showOpeningHours,
  });

  const [draft, setDraft] = React.useState<ClinicSettings | null>(null);

  React.useEffect(() => {
    if (settingsQuery.data?.data && !draft) {
      setDraft(settingsQuery.data.data);
    }
  }, [settingsQuery.data, draft]);

  const saveMutation = useMutation({
    mutationFn: (payload: ClinicSettings) => smsAdminApi.updateSettings(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["settings"] });
      toast({ variant: "success", title: "Clinic settings saved" });
    },
  });

  const resetMutation = useMutation({
    mutationFn: () => settingsApi.resetMockData(),
    onSuccess: () => {
      queryClient.invalidateQueries();
      toast({
        variant: "success",
        title: "Demo data reset",
        description: "Restored initial Ugandan clinic seed data in localStorage.",
      });
      setConfirmResetOpen(false);
    },
  });

  const auditColumns: TableColumn<AuditLogEntry>[] = [
    {
      key: "created_at",
      header: "Timestamp",
      className: "whitespace-nowrap",
      render: (r) => (
        <span className="font-body text-body-md tabular-nums text-text-secondary">
          {formatDateTime(r.created_at)}
        </span>
      ),
    },
    {
      key: "user",
      header: "Staff user",
      className: "whitespace-nowrap",
      render: (r) => <span className="font-body text-body-medium text-text-primary">{r.user_name}</span>,
    },
    {
      key: "action",
      header: "Action",
      render: (r) => (
        <Badge variant={r.action === "deleted" || r.action === "voided" ? "overdue" : "neutral"}>
          {r.action}
        </Badge>
      ),
    },
    {
      key: "record",
      header: "Record",
      className: "whitespace-nowrap",
      render: (r) => (
        <span className="font-body text-body-md tabular-nums text-text-primary">
          {r.auditable_type} #{r.auditable_id}
        </span>
      ),
    },
    {
      key: "changes",
      header: "Changes",
      render: (r) => (
        <span className="font-caption text-caption text-text-secondary">
          {r.new_values ? JSON.stringify(r.new_values) : "—"}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-lg">
      <div className="rounded border border-border bg-surface px-xl pt-sm">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="-mx-xl px-xl">
            <TabsTrigger value="clinic">Clinic settings</TabsTrigger>
            <TabsTrigger value="audit">Audit log</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {tab === "clinic" && draft ? (
        <div className="flex flex-col gap-xl">
          <Card>
            <CardHeader>
              <CardTitle>Clinic details &amp; defaults</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-md">
              <div className="grid grid-cols-1 gap-md md:grid-cols-2">
                <FormField label="Clinic name" htmlFor="st-name" required>
                  <Input
                    id="st-name"
                    value={draft.clinic_name}
                    onChange={(e) => setDraft({ ...draft, clinic_name: e.target.value })}
                  />
                </FormField>
                <FormField label="Phone" htmlFor="st-phone" required>
                  <Input
                    id="st-phone"
                    value={draft.phone}
                    onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                  />
                </FormField>
                <FormField label="Address" htmlFor="st-addr" className="md:col-span-2">
                  <Input
                    id="st-addr"
                    value={draft.address}
                    onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                  />
                </FormField>
                {!showOpeningHours && <FormField label="Working hours" htmlFor="st-hours">
                  <Input
                    id="st-hours"
                    value={draft.working_hours}
                    onChange={(e) => setDraft({ ...draft, working_hours: e.target.value })}
                  />
                </FormField>}
                <FormField label="Currency" htmlFor="st-curr">
                  <Input id="st-curr" value={draft.currency} disabled />
                </FormField>
                <FormField label="Default appointment length (minutes)" htmlFor="st-dur">
                  <Input
                    id="st-dur"
                    type="number"
                    min={15}
                    max={120}
                    value={draft.default_appointment_minutes}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        default_appointment_minutes: Math.max(15, Number(e.target.value) || 30),
                      })
                    }
                  />
                </FormField>
                <FormField
                  label="Discount approval limit (UGX)"
                  htmlFor="st-disc"
                  hint="Discounts above this require Admin or Accountant approval."
                >
                  <MoneyInput
                    id="st-disc"
                    value={draft.discount_approval_limit}
                    onChange={(v) => setDraft({ ...draft, discount_approval_limit: v })}
                  />
                </FormField>
                <FormField
                  label="Patient recall interval (months)"
                  htmlFor="st-recall"
                  hint="Patients whose last visit is older than this are counted as due for recall."
                >
                  <Input
                    id="st-recall"
                    type="number"
                    min={1}
                    max={60}
                    value={draft.recall_months ?? 6}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        recall_months: Math.max(1, Number(e.target.value) || 6),
                      })
                    }
                  />
                </FormField>
                <FormField label="Invoice footer text" htmlFor="st-footer" className="md:col-span-2">
                  <Textarea
                    id="st-footer"
                    value={draft.invoice_footer}
                    onChange={(e) => setDraft({ ...draft, invoice_footer: e.target.value })}
                  />
                </FormField>
              </div>

              <div className="flex justify-end border-t border-border pt-lg">
                <Button
                  variant="primary"
                  disabled={saveMutation.isPending}
                  onClick={() => saveMutation.mutate(draft)}
                >
                  <Save className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>{saveMutation.isPending ? "Saving..." : "Save settings"}</span>
                </Button>
              </div>
            </CardContent>
          </Card>

          {showOpeningHours && <section className="flex flex-col gap-md" aria-labelledby="opening-hours-heading">
            <h2 id="opening-hours-heading" className="font-title text-section-title">Opening hours</h2>
            {websiteSettings.isPending && <p role="status">Loading opening hours…</p>}
            {websiteSettings.isError && <p role="alert">
              Could not load opening hours. <Button variant="secondary" onClick={() => void websiteSettings.refetch()}>Retry</Button>
            </p>}
            {websiteSettings.data && <SettingsEditor section="hours" initial={websiteSettings.data.data} media={[]} />}
          </section>}

          {hasAnyMockedModule() ? (
            <Card>
              <CardHeader>
                <CardTitle>Demo mode tools</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center justify-between gap-md">
                <p className="font-body text-body-md text-text-secondary">
                  Reset the browser&apos;s localStorage mock database back to the original Ugandan demo seed.
                </p>
                <Button variant="secondary" onClick={() => setConfirmResetOpen(true)}>
                  <RotateCcw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Reset demo data</span>
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === "audit" ? (
        <div className="flex flex-col gap-md">
          <SearchInput
            value={auditSearch}
            onChange={setAuditSearch}
            label="Filter audit logs"
            placeholder="Search by staff user or record type (Payment, MedicalHistory...)"
            className="w-full sm:w-96"
          />
          <DataTable
            columns={auditColumns}
            data={auditQuery.data?.data ?? []}
            rowKey={(r) => r.id}
            dense
          />
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmResetOpen}
        onOpenChange={setConfirmResetOpen}
        title="Reset demo data?"
        description="This restores all mock patients, appointments, clinical records, invoices, and settings back to the initial Ugandan demo seed."
        confirmLabel="Reset demo data"
        destructive
        isLoading={resetMutation.isPending}
        onConfirm={() => resetMutation.mutate()}
      />
    </div>
  );
}
