import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Send } from "lucide-react";
import { patientsApi, smsAdminApi, type SmsMessage, type SmsStatus, type SmsTemplate } from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { formatDateTime } from "@/lib/formatters";
import { can } from "@/lib/permissions";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";
import { SearchInput } from "@/components/ui/search-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable, type TableColumn } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";

function smsStatusVariant(status: SmsStatus): BadgeProps["variant"] {
  if (status === "delivered") return "paid";
  if (status === "sent" || status === "queued") return "scheduled";
  return "overdue";
}

function renderTemplatePreview(body: string): string {
  return body
    .replaceAll("{patient_name}", "Namukasa Grace")
    .replaceAll("{appointment_date}", "08 Dec 2026")
    .replaceAll("{appointment_time}", "09:00")
    .replaceAll("{dentist}", "Dr. Nabukenya Ruth")
    .replaceAll("{clinic_name}", "Trust Dental")
    .replaceAll("{balance}", "UGX 180,000");
}

export function SmsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const canSend = can(user?.role, "sms.send");
  const canManageTemplates = can(user?.role, "sms.manage_templates");

  const [tab, setTab] = React.useState("log");
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");

  // Send modal
  const [sendOpen, setSendOpen] = React.useState(false);
  const [selectedPatientId, setSelectedPatientId] = React.useState("");
  const [phone, setPhone] = React.useState("+256 ");
  const [messageBody, setMessageBody] = React.useState("");
  const [sendError, setSendError] = React.useState<string | null>(null);

  // Edit template modal
  const [editingTpl, setEditingTpl] = React.useState<SmsTemplate | null>(null);
  const [tplBody, setTplBody] = React.useState("");

  const messagesQuery = useQuery({
    queryKey: ["sms", "messages", search, statusFilter],
    queryFn: () =>
      smsAdminApi.listMessages({
        search: search.trim() || undefined,
        status: statusFilter,
      }),
  });

  const templatesQuery = useQuery({
    queryKey: ["sms", "templates"],
    queryFn: () => smsAdminApi.listTemplates(),
    enabled: canManageTemplates && tab === "templates",
  });

  const automationsQuery = useQuery({
    queryKey: ["sms", "automations"],
    queryFn: () => smsAdminApi.getAutomations(),
    enabled: canManageTemplates && tab === "automations",
  });

  const patientsQuery = useQuery({
    queryKey: ["patients", "picker"],
    queryFn: () => patientsApi.list({ per_page: 100 }),
    enabled: sendOpen,
  });

  const sendMutation = useMutation({
    mutationFn: () =>
      smsAdminApi.sendMessage({
        patient_id: selectedPatientId ? Number(selectedPatientId) : null,
        phone,
        body: messageBody,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sms", "messages"] });
      toast({ variant: "success", title: "SMS sent", description: `Delivered to ${phone} (mock mode).` });
      setSendOpen(false);
      setMessageBody("");
      setSendError(null);
    },
    onError: (err) => setSendError(getPlainErrorMessage(err)),
  });

  const resendMutation = useMutation({
    mutationFn: (id: number) => smsAdminApi.resendMessage(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sms", "messages"] });
      toast({ variant: "success", title: "SMS resent and delivered" });
    },
  });

  const saveTplMutation = useMutation({
    mutationFn: () =>
      smsAdminApi.updateTemplate(editingTpl!.id, {
        name: editingTpl!.name,
        body: tplBody,
        is_active: editingTpl!.is_active,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sms", "templates"] });
      toast({ variant: "success", title: "SMS template saved" });
      setEditingTpl(null);
    },
  });

  const updateAutoMutation = useMutation({
    mutationFn: smsAdminApi.updateAutomations,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sms", "automations"] });
      toast({ variant: "success", title: "SMS automation settings saved" });
    },
  });

  const columns: TableColumn<SmsMessage>[] = [
    {
      key: "sent_at",
      header: "Sent",
      className: "whitespace-nowrap",
      render: (r) => (
        <span className="font-body text-body-md tabular-nums text-text-secondary">
          {formatDateTime(r.sent_at)}
        </span>
      ),
    },
    {
      key: "recipient",
      header: "Recipient",
      className: "whitespace-nowrap",
      render: (r) => (
        <div className="flex flex-col">
          <span className="font-body text-body-medium text-text-primary">
            {r.patient_name || "Manual recipient"}
          </span>
          <span className="font-caption text-caption tabular-nums text-text-secondary">
            {r.phone}
          </span>
        </div>
      ),
    },
    {
      key: "body",
      header: "Message",
      render: (r) => (
        <div className="flex max-w-md flex-col gap-xs">
          <span className="font-body text-body-md text-text-primary">{r.body}</span>
          {r.error ? (
            <span className="font-caption text-caption text-alert-danger-text">{r.error}</span>
          ) : null}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      className: "whitespace-nowrap",
      render: (r) => <Badge variant={smsStatusVariant(r.status)}>{r.status}</Badge>,
    },
    {
      key: "action",
      header: "Action",
      align: "right",
      className: "whitespace-nowrap",
      render: (r) =>
        r.status === "failed" && canSend ? (
          <Button variant="secondary" size="sm" onClick={() => resendMutation.mutate(r.id)}>
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Resend</span>
          </Button>
        ) : (
          <span className="font-caption text-caption text-text-muted">—</span>
        ),
    },
  ];

  const automations = automationsQuery.data?.data;

  return (
    <div className="flex flex-col gap-lg">
      <div className="rounded border border-border bg-surface px-xl pt-sm">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="-mx-xl px-xl">
            <TabsTrigger value="log">SMS log</TabsTrigger>
            {canManageTemplates ? <TabsTrigger value="templates">Templates</TabsTrigger> : null}
            {canManageTemplates ? <TabsTrigger value="automations">Automations</TabsTrigger> : null}
          </TabsList>
        </Tabs>
      </div>

      {tab === "log" ? (
        <>
          <div className="flex flex-col justify-between gap-md md:flex-row md:items-center">
            <div className="flex flex-1 flex-wrap items-center gap-md">
              <SearchInput
                value={search}
                onChange={setSearch}
                label="Search SMS log"
                placeholder="Patient name, phone or message text"
                className="w-full sm:w-80"
              />
              <div className="w-40">
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger aria-label="Filter SMS status">
                    <SelectValue placeholder="All statuses" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All statuses</SelectItem>
                    <SelectItem value="delivered">Delivered</SelectItem>
                    <SelectItem value="sent">Sent</SelectItem>
                    <SelectItem value="queued">Queued</SelectItem>
                    <SelectItem value="failed">Failed</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {canSend ? (
              <Button variant="primary" onClick={() => setSendOpen(true)}>
                <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Send SMS</span>
              </Button>
            ) : null}
          </div>

          <DataTable
            columns={columns}
            data={messagesQuery.data?.data ?? []}
            rowKey={(r) => r.id}
            dense
          />
        </>
      ) : null}

      {tab === "templates" && canManageTemplates ? (
        <div className="grid grid-cols-1 gap-lg lg:grid-cols-2">
          {(templatesQuery.data?.data ?? []).map((tpl) => (
            <Card key={tpl.id}>
              <CardHeader>
                <CardTitle>{tpl.name}</CardTitle>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setEditingTpl(tpl);
                    setTplBody(tpl.body);
                  }}
                >
                  Edit
                </Button>
              </CardHeader>
              <CardContent className="flex flex-col gap-md">
                <p className="font-body text-body-md text-text-primary">{tpl.body}</p>
                <div className="rounded border border-border bg-background p-md">
                  <p className="font-label text-label-sm text-text-secondary">Preview</p>
                  <p className="mt-xs font-caption text-caption text-text-primary">
                    {renderTemplatePreview(tpl.body)}
                  </p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      {tab === "automations" && canManageTemplates && automations ? (
        <Card>
          <CardHeader>
            <CardTitle>Automated SMS rules</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-md">
            {(
              [
                ["appointment_confirmation", "Send confirmation immediately when an appointment is booked"],
                ["appointment_reminder", "Send appointment reminder before scheduled visit"],
                ["payment_reminder", "Send periodic reminder for outstanding invoice balances"],
                ["post_treatment_follow_up", "Send post-treatment check-in message after completed visit"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center justify-between gap-md border-b border-border pb-md last:border-b-0 last:pb-0">
                <span className="font-body text-body-md text-text-primary">{label}</span>
                <input
                  type="checkbox"
                  checked={automations[key]}
                  onChange={(e) =>
                    updateAutoMutation.mutate({ ...automations, [key]: e.target.checked })
                  }
                  className="h-4 w-4 rounded-sm border-border text-primary"
                />
              </label>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* Send SMS Modal */}
      <Modal open={sendOpen} onOpenChange={setSendOpen}>
        <ModalContent title="Send manual SMS" description="Send an SMS message to a clinic patient (simulated in mock mode).">
          {sendError ? (
            <div role="alert" className="mb-md rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text">
              {sendError}
            </div>
          ) : null}
          <div className="flex flex-col gap-md">
            <FormField label="Patient (optional)" htmlFor="sms-pat">
              <Select
                value={selectedPatientId}
                onValueChange={(v) => {
                  setSelectedPatientId(v);
                  const pat = (patientsQuery.data?.data ?? []).find((p) => String(p.id) === v);
                  if (pat) setPhone(pat.phone);
                }}
              >
                <SelectTrigger id="sms-pat"><SelectValue placeholder="Pick a patient to fill phone" /></SelectTrigger>
                <SelectContent>
                  {(patientsQuery.data?.data ?? []).map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.full_name} ({p.phone})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Phone number" htmlFor="sms-phone" required>
              <Input id="sms-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </FormField>
            <FormField label="Message" htmlFor="sms-body" required hint={`${messageBody.length} / 160 characters`}>
              <Textarea id="sms-body" value={messageBody} onChange={(e) => setMessageBody(e.target.value)} placeholder="Type your plain-language message..." />
            </FormField>
          </div>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setSendOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={!phone.trim() || !messageBody.trim() || sendMutation.isPending} onClick={() => sendMutation.mutate()}>
              Send SMS
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Edit Template Modal */}
      <Modal open={Boolean(editingTpl)} onOpenChange={(o) => !o && setEditingTpl(null)}>
        <ModalContent title={`Edit template: ${editingTpl?.name ?? ""}`} description="Available placeholders: {patient_name}, {appointment_date}, {appointment_time}, {dentist}, {clinic_name}, {balance}">
          <div className="flex flex-col gap-md">
            <FormField label="Template text" htmlFor="tpl-body" required>
              <Textarea id="tpl-body" value={tplBody} onChange={(e) => setTplBody(e.target.value)} />
            </FormField>
            <div className="rounded border border-border bg-background p-md">
              <p className="font-label text-label-sm text-text-secondary">Live preview</p>
              <p className="mt-xs font-body text-body-md text-text-primary">{renderTemplatePreview(tplBody)}</p>
            </div>
          </div>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setEditingTpl(null)}>Cancel</Button>
            <Button variant="primary" disabled={!tplBody.trim() || saveTplMutation.isPending} onClick={() => saveTplMutation.mutate()}>
              Save template
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
