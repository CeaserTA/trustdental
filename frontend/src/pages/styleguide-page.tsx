import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  AlertTriangle,
  Bell,
  CalendarPlus,
  Check,
  CreditCard,
  FileText,
  MessageSquare,
  Plus,
  Receipt,
  Trash2,
  UserPlus,
} from "lucide-react";
import { formatDate, formatUGX } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DatePicker } from "@/components/ui/date-picker";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Modal, ModalClose, ModalContent, ModalFooter, ModalTrigger } from "@/components/ui/modal";
import { MoneyInput } from "@/components/ui/money-input";
import { PageHeader } from "@/components/ui/page-header";
import { SearchInput } from "@/components/ui/search-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable, type SortState, type TableColumn } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  QuickActionsGrid,
  StatCard,
  UpcomingAppointmentsPanel,
} from "@/components/patterns/dashboard-patterns";

const COLOR_GROUPS = [
  {
    title: "Surfaces & Borders",
    tokens: [
      { name: "background", hex: "#F8FAFC", className: "bg-background" },
      { name: "surface", hex: "#FFFFFF", className: "bg-surface" },
      { name: "surface-subtle", hex: "#F1F5F9", className: "bg-surface-subtle" },
      { name: "border", hex: "#E2E8F0", className: "bg-border" },
      { name: "border-strong", hex: "#CBD5E1", className: "bg-border-strong" },
    ],
  },
  {
    title: "Text & Primary",
    tokens: [
      { name: "text-primary", hex: "#0F172A", className: "bg-text-primary" },
      { name: "text-secondary", hex: "#475569", className: "bg-text-secondary" },
      { name: "text-muted", hex: "#64748B", className: "bg-text-muted" },
      { name: "primary", hex: "#2563EB", className: "bg-primary" },
      { name: "primary-hover", hex: "#1D4ED8", className: "bg-primary-hover" },
      { name: "primary-tint", hex: "#EFF6FF", className: "bg-primary-tint" },
    ],
  },
  {
    title: "Semantic Status",
    tokens: [
      { name: "status-paid-bg", hex: "#DCFCE7", className: "bg-status-paid-bg" },
      { name: "status-paid-text", hex: "#166534", className: "bg-status-paid-text" },
      { name: "status-pending-bg", hex: "#FEF3C7", className: "bg-status-pending-bg" },
      { name: "status-pending-text", hex: "#92400E", className: "bg-status-pending-text" },
      { name: "status-overdue-bg", hex: "#FEE2E2", className: "bg-status-overdue-bg" },
      { name: "status-overdue-text", hex: "#991B1B", className: "bg-status-overdue-text" },
      { name: "status-scheduled-bg", hex: "#DBEAFE", className: "bg-status-scheduled-bg" },
      { name: "status-scheduled-text", hex: "#1E40AF", className: "bg-status-scheduled-text" },
    ],
  },
];

interface SamplePatientRow {
  id: number;
  patientNumber: string;
  name: string;
  phone: string;
  lastVisit: string;
  balance: number;
  status: "paid" | "pending" | "overdue" | "scheduled";
  statusLabel: string;
}

const SAMPLE_PATIENTS: SamplePatientRow[] = [
  {
    id: 1,
    patientNumber: "TD-000123",
    name: "Namukasa Grace",
    phone: "+256 772 123 456",
    lastVisit: "2026-11-24",
    balance: 180000,
    status: "pending",
    statusLabel: "Partially paid",
  },
  {
    id: 2,
    patientNumber: "TD-000142",
    name: "Okello Moses",
    phone: "+256 701 448 912",
    lastVisit: "2026-12-02",
    balance: 0,
    status: "paid",
    statusLabel: "Paid",
  },
  {
    id: 3,
    patientNumber: "TD-000095",
    name: "Tumwine Robert",
    phone: "+256 752 674 110",
    lastVisit: "2026-11-11",
    balance: 350000,
    status: "overdue",
    statusLabel: "Overdue",
  },
  {
    id: 4,
    patientNumber: "TD-000118",
    name: "Kato Emmanuel",
    phone: "+256 774 889 201",
    lastVisit: "2026-12-08",
    balance: 0,
    status: "scheduled",
    statusLabel: "Scheduled",
  },
];

const demoFormSchema = z.object({
  patientName: z.string().min(2, "Enter the patient's full name."),
  dentist: z.string().min(1, "Select a dentist."),
  visitDate: z.string().min(1, "Select a visit date."),
  fee: z.number().min(1000, "Enter a fee of at least UGX 1,000."),
  notes: z.string().optional(),
});

type DemoFormValues = z.infer<typeof demoFormSchema>;

export function StyleguidePage() {
  const { toast } = useToast();
  const [searchValue, setSearchValue] = React.useState("");
  const [moneyDemo, setMoneyDemo] = React.useState(150000);
  const [dateDemo, setDateDemo] = React.useState("2026-12-08");
  const [sort, setSort] = React.useState<SortState>({ key: "name", direction: "asc" });
  const [page, setPage] = React.useState(1);
  const [confirmOpen, setConfirmOpen] = React.useState(false);

  const form = useForm<DemoFormValues>({
    resolver: zodResolver(demoFormSchema),
    defaultValues: {
      patientName: "Namukasa Grace",
      dentist: "nabukenya",
      visitDate: "2026-12-08",
      fee: 180000,
      notes: "Root canal follow-up for tooth 36.",
    },
  });

  const sortedPatients = React.useMemo(() => {
    const copy = [...SAMPLE_PATIENTS];
    copy.sort((a, b) => {
      const dir = sort.direction === "asc" ? 1 : -1;
      if (sort.key === "balance") return (a.balance - b.balance) * dir;
      if (sort.key === "patientNumber") return a.patientNumber.localeCompare(b.patientNumber) * dir;
      return a.name.localeCompare(b.name) * dir;
    });
    return copy;
  }, [sort]);

  const columns: TableColumn<SamplePatientRow>[] = [
    {
      key: "patientNumber",
      header: "Patient No.",
      sortable: true,
      render: (row) => (
        <span className="font-body text-body-medium tabular-nums text-text-secondary">
          {row.patientNumber}
        </span>
      ),
    },
    {
      key: "name",
      header: "Name",
      sortable: true,
      render: (row) => <span className="font-body text-body-medium text-text-primary">{row.name}</span>,
    },
    {
      key: "phone",
      header: "Phone",
      render: (row) => (
        <span className="font-body text-body-md tabular-nums text-text-secondary">{row.phone}</span>
      ),
    },
    {
      key: "lastVisit",
      header: "Last visit",
      render: (row) => (
        <span className="font-body text-body-md tabular-nums text-text-secondary">
          {formatDate(row.lastVisit)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => <Badge variant={row.status}>{row.statusLabel}</Badge>,
    },
    {
      key: "balance",
      header: "Outstanding balance",
      sortable: true,
      align: "right",
      render: (row) => (
        <span
          className={
            row.balance > 0
              ? "font-body text-body-medium tabular-nums text-status-overdue-text"
              : "font-body text-body-md tabular-nums text-text-secondary"
          }
        >
          {formatUGX(row.balance)}
        </span>
      ),
    },
    {
      key: "action",
      header: "Action",
      align: "right",
      render: (row) => (
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            toast({
              variant: "info",
              title: `Selected ${row.name}`,
              description: `Patient record ${row.patientNumber}.`,
            })
          }
        >
          View
        </Button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-2xl pb-2xl">
      <PageHeader
        title="Trust Dental Design System & Style Guide"
        description="Phase 0 visual gate: tokens, shared shadcn/ui components, states, and the three dashboard patterns."
      />

      {/* 1. Dashboard Patterns (Stat Cards, Quick Actions Grid, Upcoming Appointments Panel) */}
      <section className="flex flex-col gap-lg">
        <h2 className="font-title text-section-title text-text-primary">
          1. Dashboard patterns
        </h2>

        {/* Pattern A: 4 White Stat Cards */}
        <div className="grid grid-cols-1 gap-lg sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Today's appointments"
            value={18}
            context="4 checked in · 3 pending confirmation"
          />
          <StatCard
            label="Today's revenue"
            value={formatUGX(1450000)}
            context="6 payments recorded today"
          />
          <StatCard
            label="Outstanding balances"
            value={formatUGX(805000)}
            context="Across 4 open invoices"
          />
          <StatCard
            label="New patients this week"
            value={7}
            context="151 active patient records"
          />
        </div>

        {/* Pattern B & C: Quick Actions Grid + Upcoming Appointments Panel */}
        <div className="grid grid-cols-1 gap-xl lg:grid-cols-2 items-start">
          <QuickActionsGrid
            actions={[
              {
                id: "register",
                label: "Register patient",
                icon: <UserPlus className="h-4 w-4" strokeWidth={1.75} />,
                primary: true,
                onClick: () =>
                  toast({
                    variant: "info",
                    title: "Quick action: Register patient",
                    description: "Opens patient registration form in Phase 2.",
                  }),
              },
              {
                id: "book",
                label: "Book appointment",
                icon: <CalendarPlus className="h-4 w-4" strokeWidth={1.75} />,
              },
              {
                id: "payment",
                label: "Record payment",
                icon: <CreditCard className="h-4 w-4" strokeWidth={1.75} />,
              },
              {
                id: "plan",
                label: "New treatment plan",
                icon: <FileText className="h-4 w-4" strokeWidth={1.75} />,
              },
              {
                id: "invoice",
                label: "Create invoice",
                icon: <Receipt className="h-4 w-4" strokeWidth={1.75} />,
              },
              {
                id: "sms",
                label: "Send SMS reminder",
                icon: <MessageSquare className="h-4 w-4" strokeWidth={1.75} />,
              },
            ]}
          />

          <UpcomingAppointmentsPanel
            groups={[
              {
                dayLabel: "Today · Tue, 8 Dec 2026",
                items: [
                  {
                    id: 1,
                    time: "09:00",
                    patientName: "Namukasa Grace",
                    reason: "Root canal follow-up (36)",
                    dentistName: "Dr. Nabukenya Ruth",
                    statusLabel: "Checked in",
                    statusVariant: "pending",
                  },
                  {
                    id: 2,
                    time: "09:30",
                    patientName: "Okello Moses",
                    reason: "Composite filling (14)",
                    dentistName: "Dr. Ssemogerere Paul",
                    statusLabel: "Scheduled",
                    statusVariant: "scheduled",
                  },
                ],
              },
              {
                dayLabel: "Tomorrow · Wed, 9 Dec 2026",
                items: [
                  {
                    id: 3,
                    time: "09:00",
                    patientName: "Namatovu Betty",
                    reason: "New patient consultation",
                    dentistName: "Dr. Mugisha Ivan",
                    statusLabel: "Confirmed",
                    statusVariant: "paid",
                  },
                  {
                    id: 4,
                    time: "14:00",
                    patientName: "Byaruhanga Samuel",
                    reason: "Orthodontic wire adjustment",
                    dentistName: "Dr. Ssemogerere Paul",
                    statusLabel: "Scheduled",
                    statusVariant: "scheduled",
                  },
                ],
              },
            ]}
          />
        </div>
      </section>

      {/* 2. Color Tokens */}
      <section className="flex flex-col gap-lg">
        <h2 className="font-title text-section-title text-text-primary">2. Color tokens</h2>
        <div className="grid grid-cols-1 gap-lg lg:grid-cols-3">
          {COLOR_GROUPS.map((group) => (
            <Card key={group.title}>
              <CardHeader>
                <CardTitle>{group.title}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-sm">
                {group.tokens.map((t) => (
                  <div key={t.name} className="flex items-center justify-between gap-md">
                    <div className="flex items-center gap-sm">
                      <span
                        className={`h-6 w-6 shrink-0 rounded-sm border border-border ${t.className}`}
                        aria-hidden="true"
                      />
                      <span className="font-body text-body-medium text-text-primary">{t.name}</span>
                    </div>
                    <span className="font-caption text-caption tabular-nums text-text-secondary">
                      {t.hex}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* 3. Typography Scale */}
      <section className="flex flex-col gap-lg">
        <h2 className="font-title text-section-title text-text-primary">3. Typography scale (Inter)</h2>
        <Card>
          <CardContent className="divide-y divide-border">
            <div className="flex flex-col justify-between gap-xs py-md first:pt-0 sm:flex-row sm:items-baseline">
              <span className="font-title text-page-title text-text-primary">Page title — Receptionist dashboard</span>
              <span className="font-caption text-caption text-text-muted">24px / 32px · 600</span>
            </div>
            <div className="flex flex-col justify-between gap-xs py-md sm:flex-row sm:items-baseline">
              <span className="font-title text-section-title text-text-primary">Section title — Today&apos;s appointments</span>
              <span className="font-caption text-caption text-text-muted">18px / 26px · 600</span>
            </div>
            <div className="flex flex-col justify-between gap-xs py-md sm:flex-row sm:items-baseline">
              <span className="font-title text-card-title text-text-primary">Card title — Personal details</span>
              <span className="font-caption text-caption text-text-muted">16px / 24px · 600</span>
            </div>
            <div className="flex flex-col justify-between gap-xs py-md sm:flex-row sm:items-baseline">
              <span className="font-metric text-metric-value tabular-nums text-text-primary">UGX 180,000</span>
              <span className="font-caption text-caption text-text-muted">metric-value · tabular-nums</span>
            </div>
            <div className="flex flex-col justify-between gap-xs py-md sm:flex-row sm:items-baseline">
              <span className="font-body text-body-md text-text-primary">
                Body copy (14px) — Patient number TD-000123, phone +256 772 123 456.
              </span>
              <span className="font-caption text-caption text-text-muted">14px / 20px · 400</span>
            </div>
            <div className="flex flex-col justify-between gap-xs py-md last:pb-0 sm:flex-row sm:items-baseline">
              <span className="font-caption text-caption text-text-secondary">
                Caption (12px) — Verified 14 Aug 2025 · Kololo, Kampala
              </span>
              <span className="font-caption text-caption text-text-muted">12px / 16px · 400</span>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 4. Buttons & States */}
      <section className="flex flex-col gap-lg">
        <h2 className="font-title text-section-title text-text-primary">4. Buttons & states</h2>
        <Card>
          <CardContent className="flex flex-col gap-lg">
            <div className="flex flex-wrap items-center gap-md">
              <Button variant="primary">
                <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Register patient</span>
              </Button>
              <Button variant="secondary">
                <CalendarPlus className="h-4 w-4 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
                <span>Book appointment</span>
              </Button>
              <Button variant="ghost">
                <Check className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Check in</span>
              </Button>
              <Button variant="destructive">
                <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Void invoice</span>
              </Button>
              <Button variant="secondary" size="sm">
                View (compact 32px)
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-md border-t border-border pt-lg">
              <Button variant="primary" disabled>
                Primary disabled
              </Button>
              <Button variant="secondary" disabled>
                Secondary disabled
              </Button>
              <Button variant="primary" className="bg-primary-hover">
                Primary hover state
              </Button>
              <Button variant="primary" className="ring-2 ring-primary ring-offset-2">
                Primary focus state
              </Button>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 5. Badges & Clinical Alert */}
      <section className="flex flex-col gap-lg">
        <h2 className="font-title text-section-title text-text-primary">5. Badges & clinical alert</h2>
        <Card>
          <CardContent className="flex flex-col gap-lg">
            <div className="flex flex-wrap items-center gap-sm">
              <Badge variant="paid">Completed / Paid</Badge>
              <Badge variant="pending">Checked in / Partially paid</Badge>
              <Badge variant="overdue">Cancelled / Overdue</Badge>
              <Badge variant="scheduled">Scheduled</Badge>
              <Badge variant="primary">Active filter</Badge>
              <Badge variant="neutral">TD-000123</Badge>
            </div>

            <div
              role="alert"
              className="flex items-center gap-md rounded border border-alert-danger-border bg-alert-danger-bg px-lg py-md text-alert-danger-text"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="font-body text-body-semibold">Allergy: Penicillin</span>
              <span className="font-body text-body-md">
                — Verified 14 Aug 2025 · Avoid amoxicillin and penicillin-class antibiotics.
              </span>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 6. Form Controls, States & Zod Form */}
      <section className="flex flex-col gap-lg">
        <h2 className="font-title text-section-title text-text-primary">6. Form controls & states</h2>
        <div className="grid grid-cols-1 gap-xl lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Input states</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-lg">
              <FormField label="Search input" htmlFor="sg-search">
                <SearchInput
                  id="sg-search"
                  value={searchValue}
                  onChange={setSearchValue}
                  placeholder="Name, phone (+256...) or TD-000123"
                />
              </FormField>

              <FormField label="Default text input" htmlFor="sg-default" hint="Standard 40px height">
                <Input id="sg-default" defaultValue="Namukasa Grace" />
              </FormField>

              <FormField
                label="Error state input"
                htmlFor="sg-error"
                required
                error="Enter a valid Ugandan phone number (+256...)."
              >
                <Input id="sg-error" defaultValue="0772" error />
              </FormField>

              <FormField label="Disabled input" htmlFor="sg-disabled">
                <Input id="sg-disabled" value="TD-000123" disabled />
              </FormField>

              <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                <FormField label="Money input (UGX)" htmlFor="sg-money">
                  <MoneyInput id="sg-money" value={moneyDemo} onChange={setMoneyDemo} />
                </FormField>
                <FormField label="Date picker" htmlFor="sg-date">
                  <DatePicker id="sg-date" value={dateDemo} onChange={setDateDemo} />
                </FormField>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Validated form (React Hook Form + Zod)</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                className="flex flex-col gap-lg"
                onSubmit={form.handleSubmit((values) => {
                  toast({
                    variant: "success",
                    title: "Visit details validated",
                    description: `${values.patientName} · ${formatUGX(values.fee)} on ${formatDate(values.visitDate)}`,
                  });
                })}
                noValidate
              >
                <FormField
                  label="Patient full name"
                  htmlFor="demo-patient"
                  required
                  error={form.formState.errors.patientName?.message}
                >
                  <Input
                    id="demo-patient"
                    error={Boolean(form.formState.errors.patientName)}
                    {...form.register("patientName")}
                  />
                </FormField>

                <FormField
                  label="Assigned dentist"
                  htmlFor="demo-dentist"
                  required
                  error={form.formState.errors.dentist?.message}
                >
                  <Select
                    value={form.watch("dentist")}
                    onValueChange={(val) => form.setValue("dentist", val, { shouldValidate: true })}
                  >
                    <SelectTrigger id="demo-dentist" error={Boolean(form.formState.errors.dentist)}>
                      <SelectValue placeholder="Select dentist" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="nabukenya">Dr. Nabukenya Ruth</SelectItem>
                      <SelectItem value="ssemogerere">Dr. Ssemogerere Paul</SelectItem>
                      <SelectItem value="mugisha">Dr. Mugisha Ivan</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>

                <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                  <FormField
                    label="Visit date"
                    htmlFor="demo-date"
                    required
                    error={form.formState.errors.visitDate?.message}
                  >
                    <DatePicker
                      id="demo-date"
                      value={form.watch("visitDate")}
                      onChange={(v) => form.setValue("visitDate", v, { shouldValidate: true })}
                      error={Boolean(form.formState.errors.visitDate)}
                    />
                  </FormField>

                  <FormField
                    label="Consultation fee"
                    htmlFor="demo-fee"
                    required
                    error={form.formState.errors.fee?.message}
                  >
                    <MoneyInput
                      id="demo-fee"
                      value={form.watch("fee")}
                      onChange={(v) => form.setValue("fee", v, { shouldValidate: true })}
                      error={Boolean(form.formState.errors.fee)}
                    />
                  </FormField>
                </div>

                <FormField label="Clinical notes" htmlFor="demo-notes">
                  <Textarea id="demo-notes" {...form.register("notes")} />
                </FormField>

                <div className="flex items-center justify-end gap-sm border-t border-border pt-lg">
                  <Button type="button" variant="secondary" onClick={() => form.reset()}>
                    Cancel
                  </Button>
                  <Button type="submit">Save</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* 7. Tabs */}
      <section className="flex flex-col gap-lg">
        <h2 className="font-title text-section-title text-text-primary">7. Tabs (patient hub pattern)</h2>
        <Card>
          <CardContent className="pt-md">
            <Tabs defaultValue="overview">
              <TabsList>
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="medical">Medical History</TabsTrigger>
                <TabsTrigger value="plans">Treatment Plans</TabsTrigger>
                <TabsTrigger value="visits">Visits</TabsTrigger>
                <TabsTrigger value="files">Files</TabsTrigger>
                <TabsTrigger value="billing">Billing</TabsTrigger>
                <TabsTrigger value="messages">Messages</TabsTrigger>
              </TabsList>
              <TabsContent value="overview">
                <p className="font-body text-body-md text-text-secondary">
                  Overview tab: key patient demographics, allergies banner, upcoming appointments,
                  outstanding balance, and recent visits.
                </p>
              </TabsContent>
              <TabsContent value="medical">
                <p className="font-body text-body-md text-text-secondary">
                  Medical &amp; dental history tab (hidden from Accountant role).
                </p>
              </TabsContent>
              <TabsContent value="plans">
                <p className="font-body text-body-md text-text-secondary">
                  Treatment plans tab with service line items and completion tracking.
                </p>
              </TabsContent>
              <TabsContent value="visits">
                <p className="font-body text-body-md text-text-secondary">
                  Chronological clinical visit history timeline.
                </p>
              </TabsContent>
              <TabsContent value="files">
                <p className="font-body text-body-md text-text-secondary">
                  Private X-rays, photos, consent forms, and documents.
                </p>
              </TabsContent>
              <TabsContent value="billing">
                <p className="font-body text-body-md text-text-secondary">
                  Patient invoices, insurance portions, and payment receipts.
                </p>
              </TabsContent>
              <TabsContent value="messages">
                <p className="font-body text-body-md text-text-secondary">
                  SMS communication log and patient opt-out status.
                </p>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </section>

      {/* 8. Table (Sortable + Paginated) & Empty State */}
      <section className="flex flex-col gap-lg">
        <h2 className="font-title text-section-title text-text-primary">8. Data table & empty state</h2>
        <DataTable
          columns={columns}
          data={sortedPatients}
          rowKey={(r) => r.id}
          sort={sort}
          onSortChange={setSort}
          dense
          pagination={{
            page,
            perPage: 12,
            total: 48,
            onPageChange: setPage,
            itemLabel: "patients",
          }}
        />

        <EmptyState
          title="No appointments for this filter"
          description="No appointments match the selected dentist and status. Book a new appointment or clear your filters."
          action={
            <Button variant="primary">
              <CalendarPlus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Book appointment</span>
            </Button>
          }
        />
      </section>

      {/* 9. Modal, ConfirmDialog & Toasts */}
      <section className="flex flex-col gap-lg">
        <h2 className="font-title text-section-title text-text-primary">
          9. Modals, confirmation dialogs & toasts
        </h2>
        <Card>
          <CardContent className="flex flex-wrap items-center gap-md">
            <Modal>
              <ModalTrigger asChild>
                <Button variant="secondary">Open modal</Button>
              </ModalTrigger>
              <ModalContent
                title="Record payment"
                description="Invoice INV-000245 · Namukasa Grace (Balance UGX 180,000)"
              >
                <div className="flex flex-col gap-md">
                  <FormField label="Amount received" htmlFor="modal-amount" required>
                    <MoneyInput id="modal-amount" value={180000} onChange={() => {}} />
                  </FormField>
                  <FormField label="Payment reference" htmlFor="modal-ref">
                    <Input id="modal-ref" placeholder="MTN MoMo transaction ID or receipt note" />
                  </FormField>
                </div>
                <ModalFooter>
                  <ModalClose asChild>
                    <Button variant="secondary">Cancel</Button>
                  </ModalClose>
                  <ModalClose asChild>
                    <Button
                      variant="primary"
                      onClick={() =>
                        toast({
                          variant: "success",
                          title: "Payment recorded",
                          description: "Receipt RCP-000813 generated for UGX 180,000.",
                        })
                      }
                    >
                      Save payment
                    </Button>
                  </ModalClose>
                </ModalFooter>
              </ModalContent>
            </Modal>

            <Button variant="destructive" onClick={() => setConfirmOpen(true)}>
              <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Open confirm dialog</span>
            </Button>

            <Button
              variant="secondary"
              onClick={() =>
                toast({
                  variant: "success",
                  title: "Patient registered",
                  description: "Namatovu Betty was assigned patient number TD-000152.",
                })
              }
            >
              <Bell className="h-4 w-4 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
              <span>Success toast</span>
            </Button>

            <Button
              variant="secondary"
              onClick={() =>
                toast({
                  variant: "error",
                  title: "Appointment conflict",
                  description: "Dr. Nabukenya Ruth already has a booking at 09:00.",
                })
              }
            >
              <AlertTriangle className="h-4 w-4 text-alert-danger-text" strokeWidth={1.75} aria-hidden="true" />
              <span>Error toast</span>
            </Button>
          </CardContent>
        </Card>

        <ConfirmDialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          title="Void invoice INV-000245?"
          description="Voiding invoice INV-000245 for Namukasa Grace cannot be undone. This action will be recorded in the audit log."
          confirmLabel="Void invoice"
          destructive
          onConfirm={() => {
            setConfirmOpen(false);
            toast({
              variant: "info",
              title: "Invoice INV-000245 voided",
              description: "Audit entry recorded.",
            });
          }}
        />
      </section>
    </div>
  );
}
