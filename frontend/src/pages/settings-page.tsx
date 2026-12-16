import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import {
  hasAnyMockedModule,
  schedulesApi,
  settingsApi,
  smsAdminApi,
  type AuditLogEntry,
  type ClinicSettings,
  type ShiftTemplate,
} from "@/api";
import { websiteAdminApi, websiteAdminEnabled } from "@/api/website-admin";
import { getPlainErrorMessage } from "@/lib/api-errors";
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

  // Shift templates (Admin)
  const shiftTemplatesQuery = useQuery({
    queryKey: ["shift-templates"],
    queryFn: () => schedulesApi.listShiftTemplates(),
    enabled: tab === "clinic",
  });
  const [newTplName, setNewTplName] = React.useState("");
  const [newTplStart, setNewTplStart] = React.useState("08:00");
  const [newTplEnd, setNewTplEnd] = React.useState("13:00");
  const [editingTpl, setEditingTpl] = React.useState<ShiftTemplate | null>(null);

  const createTplMutation = useMutation({
    mutationFn: schedulesApi.createShiftTemplate,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["shift-templates"] });
      setNewTplName("");
      toast({ variant: "success", title: "Shift template created" });
    },
    onError: (err) => {
      toast({ variant: "error", title: "Could not create shift template", description: getPlainErrorMessage(err) });
    },
  });

  const updateTplMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: { name: string; start_time: string; end_time: string } }) =>
      schedulesApi.updateShiftTemplate(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["shift-templates"] });
      setEditingTpl(null);
      toast({ variant: "success", title: "Shift template updated" });
    },
    onError: (err) => {
      toast({ variant: "error", title: "Could not update shift template", description: getPlainErrorMessage(err) });
    },
  });

  const deleteTplMutation = useMutation({
    mutationFn: (id: number) => schedulesApi.deleteShiftTemplate(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["shift-templates"] });
      toast({ variant: "success", title: "Shift template deleted" });
    },
    onError: (err) => {
      toast({ variant: "error", title: "Could not delete shift template", description: getPlainErrorMessage(err) });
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
                <FormField label="Invoice footer text" htmlFor="st-footer" className="md:col-span-2">
                  <Textarea
                    id="st-footer"
                    value={draft.invoice_footer}
                    onChange={(e) => setDraft({ ...draft, invoice_footer: e.target.value })}
                  />
                </FormField>
                <div className="md:col-span-2">
                  <label className="inline-flex cursor-pointer items-start gap-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={Boolean(draft.allow_receptionist_override)}
                      onChange={(e) =>
                        setDraft({ ...draft, allow_receptionist_override: e.target.checked })
                      }
                    />
                    <span className="flex flex-col">
                      <span className="font-body text-body-medium text-text-primary">
                        Allow receptionists to override dentist shifts
                      </span>
                      <span className="font-caption text-caption text-text-secondary">
                        Off by default. When enabled, receptionists can book outside a dentist&apos;s shift
                        or during time off by providing a required reason (logged in the audit log).
                      </span>
                    </span>
                  </label>
                </div>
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

          {/* Shift Templates Editor (Admin) */}
          <Card>
            <CardHeader>
              <CardTitle>Shift templates</CardTitle>
              <p className="mt-xs font-body text-body-md text-text-secondary">
                Reusable shift definitions used in the dentist Roster grid (e.g. Morning 08:00–13:00, Afternoon 13:00–17:00).
              </p>
            </CardHeader>
            <CardContent className="flex flex-col gap-md">
              <div className="divide-y divide-border rounded border border-border">
                {(shiftTemplatesQuery.data?.data ?? []).map((tpl) => {
                  const isEditing = editingTpl?.id === tpl.id;
                  return (
                    <div
                      key={tpl.id}
                      className="flex flex-wrap items-center justify-between gap-md p-md"
                    >
                      {isEditing && editingTpl ? (
                        <div className="flex flex-1 flex-wrap items-center gap-sm">
                          <Input
                            value={editingTpl.name}
                            onChange={(e) => setEditingTpl({ ...editingTpl, name: e.target.value })}
                            className="w-48"
                            aria-label="Template name"
                          />
                          <Input
                            type="time"
                            value={editingTpl.start_time}
                            onChange={(e) =>
                              setEditingTpl({ ...editingTpl, start_time: e.target.value })
                            }
                            className="w-32 tabular-nums"
                            aria-label="Template start time"
                          />
                          <span className="font-body text-body-md text-text-secondary">to</span>
                          <Input
                            type="time"
                            value={editingTpl.end_time}
                            onChange={(e) =>
                              setEditingTpl({ ...editingTpl, end_time: e.target.value })
                            }
                            className="w-32 tabular-nums"
                            aria-label="Template end time"
                          />
                          <div className="ml-auto flex items-center gap-xs">
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              disabled={updateTplMutation.isPending}
                              onClick={() =>
                                updateTplMutation.mutate({
                                  id: editingTpl.id,
                                  payload: {
                                    name: editingTpl.name,
                                    start_time: editingTpl.start_time,
                                    end_time: editingTpl.end_time,
                                  },
                                })
                              }
                            >
                              Save
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setEditingTpl(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-col">
                            <span className="font-body text-body-medium text-text-primary">
                              {tpl.name}
                            </span>
                            <span className="font-caption text-caption tabular-nums text-text-secondary">
                              {tpl.start_time} – {tpl.end_time}
                            </span>
                          </div>
                          <div className="flex items-center gap-xs">
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => setEditingTpl({ ...tpl })}
                            >
                              Edit
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={deleteTplMutation.isPending}
                              onClick={() => deleteTplMutation.mutate(tpl.id)}
                            >
                              <Trash2 className="h-4 w-4 text-text-secondary" strokeWidth={1.75} />
                            </Button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newTplName.trim()) return;
                  createTplMutation.mutate({
                    name: newTplName.trim(),
                    start_time: newTplStart,
                    end_time: newTplEnd,
                  });
                }}
                className="flex flex-wrap items-end gap-sm rounded border border-border bg-surface-subtle p-md"
              >
                <FormField label="New template name" htmlFor="tpl-name" className="min-w-[180px] flex-1">
                  <Input
                    id="tpl-name"
                    placeholder="e.g. Evening"
                    value={newTplName}
                    onChange={(e) => setNewTplName(e.target.value)}
                  />
                </FormField>
                <FormField label="Start" htmlFor="tpl-start" className="w-32">
                  <Input
                    id="tpl-start"
                    type="time"
                    value={newTplStart}
                    onChange={(e) => setNewTplStart(e.target.value)}
                    className="tabular-nums"
                  />
                </FormField>
                <FormField label="End" htmlFor="tpl-end" className="w-32">
                  <Input
                    id="tpl-end"
                    type="time"
                    value={newTplEnd}
                    onChange={(e) => setNewTplEnd(e.target.value)}
                    className="tabular-nums"
                  />
                </FormField>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={createTplMutation.isPending || !newTplName.trim()}
                >
                  <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Add template</span>
                </Button>
              </form>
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
