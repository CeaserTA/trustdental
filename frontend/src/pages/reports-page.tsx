import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Plus, Printer, Trash2 } from "lucide-react";
import { reportsApi, type ConsultationExceptionRow, type Expense, type PaymentMethod } from "@/api";
import { formatClinicDayLabel, formatDate, formatDateTime, formatUGX, getClinicTodayIso } from "@/lib/formatters";
import { exportRowsToCsv } from "@/lib/report-utils";
import { StatCard } from "@/components/patterns/dashboard-patterns";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DatePicker } from "@/components/ui/date-picker";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable, type TableColumn } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";

const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  card: "Card (POS)",
  mobile_money: "Mobile Money",
  insurance: "Insurance",
  other: "Other",
};

export function ReportsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [tab, setTab] = React.useState("overview");
  const [fromDate, setFromDate] = React.useState("2026-11-01");
  const [toDate, setToDate] = React.useState("2026-12-31");

  // Expense modal state
  const [expModalOpen, setExpModalOpen] = React.useState(false);
  const [expCategoryId, setExpCategoryId] = React.useState("1");
  const [expDesc, setExpDesc] = React.useState("");
  const [expAmount, setExpAmount] = React.useState(0);
  const clinicToday = getClinicTodayIso();
  const [expDate, setExpDate] = React.useState(clinicToday);
  const [expMethod, setExpMethod] = React.useState<PaymentMethod>("cash");
  const [expRef, setExpRef] = React.useState("");
  const [deletingExp, setDeletingExp] = React.useState<Expense | null>(null);

  const summaryQuery = useQuery({
    queryKey: ["reports", "summary", fromDate, toDate],
    queryFn: () => reportsApi.getSummary(fromDate, toDate),
  });

  const dailyCashQuery = useQuery({
    queryKey: ["reports", "daily-cash", clinicToday],
    queryFn: () => reportsApi.getSummary(clinicToday, clinicToday),
    enabled: tab === "cash",
  });

  const expensesQuery = useQuery({
    queryKey: ["expenses", fromDate, toDate],
    queryFn: () => reportsApi.listExpenses({ from: fromDate, to: toDate }),
    enabled: tab === "expenses",
  });

  const categoriesQuery = useQuery({
    queryKey: ["expense-categories"],
    queryFn: () => reportsApi.listExpenseCategories(),
  });

  const exceptionsQuery = useQuery({
    queryKey: ["reports", "consultation-exceptions", fromDate, toDate],
    queryFn: () => reportsApi.getConsultationExceptions(fromDate, toDate),
    enabled: tab === "exceptions",
  });

  const createExpenseMutation = useMutation({
    mutationFn: () =>
      reportsApi.createExpense({
        expense_category_id: Number(expCategoryId),
        description: expDesc,
        amount: expAmount,
        expense_date: expDate,
        payment_method: expMethod,
        reference: expRef || null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["expenses"] });
      queryClient.invalidateQueries({ queryKey: ["reports"] });
      toast({ variant: "success", title: "Expense recorded" });
      setExpModalOpen(false);
      setExpDesc("");
      setExpAmount(0);
      setExpRef("");
    },
  });

  const deleteExpenseMutation = useMutation({
    mutationFn: (id: number) => reportsApi.deleteExpense(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["expenses"] });
      queryClient.invalidateQueries({ queryKey: ["reports"] });
      toast({ variant: "info", title: "Expense removed" });
      setDeletingExp(null);
    },
  });

  const summary = summaryQuery.data?.data;

  const handleExportCsv = () => {
    if (!summary) return;
    exportRowsToCsv(
      `trust-dental-report-${fromDate}-to-${toDate}.csv`,
      ["Section", "Item", "Count / Qty", "Amount (UGX)"],
      [
        ["Summary", "Total income", "", summary.totalIncome],
        ["Summary", "Total expenses", "", summary.totalExpenses],
        ["Summary", "Net income", "", summary.netIncome],
        ["Summary", "Outstanding balances", "", summary.totalOutstanding],
        ...summary.byMethod.map((m) => ["Income by method", METHOD_LABELS[m.method], m.count, m.total]),
        ...summary.byService.map((s) => ["Income by service", s.service, s.quantity, s.total]),
        ...summary.byExpenseCategory.map((e) => ["Expenses by category", e.category, e.count, e.total]),
      ]
    );
    toast({ variant: "success", title: "CSV exported" });
  };

  const expenseColumns: TableColumn<Expense>[] = [
    {
      key: "date",
      header: "Date",
      className: "whitespace-nowrap",
      render: (r) => (
        <span className="font-body text-body-md tabular-nums text-text-secondary">
          {formatDate(r.expense_date)}
        </span>
      ),
    },
    {
      key: "category",
      header: "Category",
      render: (r) => <Badge variant="neutral">{r.category_name}</Badge>,
    },
    {
      key: "description",
      header: "Description",
      render: (r) => <span className="font-body text-body-medium text-text-primary">{r.description}</span>,
    },
    {
      key: "method",
      header: "Method",
      className: "whitespace-nowrap",
      render: (r) => (
        <span className="font-body text-body-md text-text-secondary">
          {METHOD_LABELS[r.payment_method]}
        </span>
      ),
    },
    {
      key: "amount",
      header: "Amount (UGX)",
      align: "right",
      className: "whitespace-nowrap",
      render: (r) => (
        <span className="font-body text-body-medium tabular-nums text-status-overdue-text">
          {formatUGX(r.amount)}
        </span>
      ),
    },
    {
      key: "action",
      header: "Action",
      align: "right",
      render: (r) => (
        <Button variant="destructive" size="sm" onClick={() => setDeletingExp(r)}>
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>Remove</span>
        </Button>
      ),
    },
  ];

  const exceptionColumns: TableColumn<ConsultationExceptionRow>[] = [
    {
      key: "date",
      header: "Date & time",
      className: "whitespace-nowrap",
      render: (r) => (
        <span className="font-body text-body-md tabular-nums text-text-secondary">
          {r.date ? formatDateTime(r.date) : "—"}
        </span>
      ),
    },
    {
      key: "patient",
      header: "Patient",
      render: (r) => (
        <div className="flex flex-col">
          <span className="font-body text-body-medium text-text-primary">{r.patient_name}</span>
          <span className="font-caption text-caption tabular-nums text-text-secondary">
            {r.patient_number} · Visit #{r.visit_id}
          </span>
        </div>
      ),
    },
    {
      key: "method",
      header: "Method",
      className: "whitespace-nowrap",
      render: (r) => (
        <Badge variant={r.method === "insurance" ? "scheduled" : "pending"}>
          {r.method === "insurance" ? "Insurance" : "Waiver"}
        </Badge>
      ),
    },
    {
      key: "detail",
      header: "Insurer / reason",
      render: (r) => <span className="font-body text-body-md text-text-primary">{r.detail || "—"}</span>,
    },
    {
      key: "amount",
      header: "Amount (UGX)",
      align: "right",
      className: "whitespace-nowrap",
      render: (r) => (
        <span className="font-body text-body-medium tabular-nums text-text-primary">
          {formatUGX(r.amount)}
        </span>
      ),
    },
    {
      key: "actor",
      header: "Approved / cleared by",
      className: "whitespace-nowrap",
      render: (r) => (
        <span className="font-body text-body-md text-text-secondary">{r.actor_name || "—"}</span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-lg">
      {/* Tabs + Date Range & Export Toolbar */}
      <div className="flex flex-col gap-md rounded border border-border bg-surface p-lg print:hidden">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="-mx-lg px-lg">
            <TabsTrigger value="overview">Financial reports</TabsTrigger>
            <TabsTrigger value="expenses">Expenses</TabsTrigger>
            <TabsTrigger value="cash">Daily cash summary</TabsTrigger>
            <TabsTrigger value="exceptions">Consultation exceptions</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex flex-col justify-between gap-md md:flex-row md:items-end">
          <div className="flex flex-wrap items-end gap-md">
            <FormField label="From" htmlFor="rep-from" className="w-44">
              <DatePicker id="rep-from" value={fromDate} onChange={setFromDate} />
            </FormField>
            <FormField label="To" htmlFor="rep-to" className="w-44">
              <DatePicker id="rep-to" value={toDate} onChange={setToDate} />
            </FormField>
          </div>

          <div className="flex flex-wrap items-center gap-sm">
            {tab === "expenses" ? (
              <Button variant="primary" onClick={() => setExpModalOpen(true)}>
                <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Record expense</span>
              </Button>
            ) : null}
            <Button variant="secondary" onClick={handleExportCsv}>
              <Download className="h-4 w-4 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
              <span>Export CSV</span>
            </Button>
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer className="h-4 w-4 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
              <span>Print / PDF</span>
            </Button>
          </div>
        </div>
      </div>

      {/* FINANCIAL REPORTS OVERVIEW */}
      {tab === "overview" && summary ? (
        <div className="flex flex-col gap-xl">
          <div className="grid grid-cols-1 gap-lg sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Total income"
              value={formatUGX(summary.totalIncome)}
              context={`${formatDate(fromDate)} – ${formatDate(toDate)}`}
            />
            <StatCard
              label="Total expenses"
              value={formatUGX(summary.totalExpenses)}
              context={`${summary.byExpenseCategory.reduce((s, e) => s + e.count, 0)} recorded expenses`}
            />
            <StatCard
              label="Net income (P&L)"
              value={formatUGX(summary.netIncome)}
              context="Income minus expenses"
            />
            <StatCard
              label="Outstanding balances"
              value={formatUGX(summary.totalOutstanding)}
              context="Unpaid patient invoices"
            />
          </div>

          <div className="grid grid-cols-1 gap-xl lg:grid-cols-2">
            {/* Income by payment method */}
            <Card>
              <CardHeader>
                <CardTitle>Income by payment method</CardTitle>
              </CardHeader>
              <CardContent>
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="py-sm font-label text-label-sm uppercase text-text-secondary">Method</th>
                      <th className="py-sm text-right font-label text-label-sm uppercase text-text-secondary">Payments</th>
                      <th className="py-sm text-right font-label text-label-sm uppercase text-text-secondary">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {summary.byMethod.map((row) => (
                      <tr key={row.method}>
                        <td className="py-sm font-body text-body-medium text-text-primary">{METHOD_LABELS[row.method]}</td>
                        <td className="py-sm text-right font-body text-body-md tabular-nums text-text-secondary">{row.count}</td>
                        <td className="py-sm text-right font-body text-body-medium tabular-nums text-text-primary">{formatUGX(row.total)}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-border font-semibold">
                      <td className="py-sm font-body text-body-semibold text-text-primary">Total</td>
                      <td className="py-sm text-right tabular-nums">{summary.byMethod.reduce((s, r) => s + r.count, 0)}</td>
                      <td className="py-sm text-right tabular-nums text-status-paid-text">{formatUGX(summary.totalIncome)}</td>
                    </tr>
                  </tbody>
                </table>
              </CardContent>
            </Card>

            {/* Expenses by category */}
            <Card>
              <CardHeader>
                <CardTitle>Expenses by category</CardTitle>
              </CardHeader>
              <CardContent>
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="py-sm font-label text-label-sm uppercase text-text-secondary">Category</th>
                      <th className="py-sm text-right font-label text-label-sm uppercase text-text-secondary">Entries</th>
                      <th className="py-sm text-right font-label text-label-sm uppercase text-text-secondary">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {summary.byExpenseCategory.map((row) => (
                      <tr key={row.category}>
                        <td className="py-sm font-body text-body-medium text-text-primary">{row.category}</td>
                        <td className="py-sm text-right font-body text-body-md tabular-nums text-text-secondary">{row.count}</td>
                        <td className="py-sm text-right font-body text-body-medium tabular-nums text-text-primary">{formatUGX(row.total)}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-border font-semibold">
                      <td className="py-sm font-body text-body-semibold text-text-primary">Total</td>
                      <td className="py-sm text-right tabular-nums">{summary.byExpenseCategory.reduce((s, r) => s + r.count, 0)}</td>
                      <td className="py-sm text-right tabular-nums text-status-overdue-text">{formatUGX(summary.totalExpenses)}</td>
                    </tr>
                  </tbody>
                </table>
              </CardContent>
            </Card>

            {/* Income by service */}
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Billed revenue by service</CardTitle>
              </CardHeader>
              <CardContent>
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="py-sm font-label text-label-sm uppercase text-text-secondary">Service</th>
                      <th className="py-sm text-right font-label text-label-sm uppercase text-text-secondary">Quantity</th>
                      <th className="py-sm text-right font-label text-label-sm uppercase text-text-secondary">Billed total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {summary.byService.map((row) => (
                      <tr key={row.service}>
                        <td className="py-sm font-body text-body-medium text-text-primary">{row.service}</td>
                        <td className="py-sm text-right font-body text-body-md tabular-nums text-text-secondary">{row.quantity}</td>
                        <td className="py-sm text-right font-body text-body-medium tabular-nums text-text-primary">{formatUGX(row.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}

      {/* EXPENSES TAB */}
      {tab === "expenses" ? (
        <DataTable
          columns={expenseColumns}
          data={expensesQuery.data?.data ?? []}
          rowKey={(r) => r.id}
          dense
          emptyTitle="No expenses in this date range"
          emptyDescription="Record clinic expenses such as consumables, lab fees, or utilities."
        />
      ) : null}

      {/* CONSULTATION EXCEPTIONS TAB */}
      {tab === "exceptions" ? (
        <div className="flex flex-col gap-lg">
          <div className="grid grid-cols-1 gap-lg sm:grid-cols-3">
            <StatCard
              label="Insurance clearances (100%)"
              value={formatUGX(exceptionsQuery.data?.data.totals.insurance_total ?? 0)}
              context={`${exceptionsQuery.data?.data.totals.insurance_count ?? 0} consultation(s) fully covered`}
            />
            <StatCard
              label="Insurance co-pay clearances"
              value={formatUGX(exceptionsQuery.data?.data.totals.insurance_copay_total ?? 0)}
              context={`${exceptionsQuery.data?.data.totals.insurance_copay_count ?? 0} consultation(s) with patient co-pay`}
            />
            <StatCard
              label="Admin waivers"
              value={formatUGX(exceptionsQuery.data?.data.totals.waiver_total ?? 0)}
              context={`${exceptionsQuery.data?.data.totals.waiver_count ?? 0} consultation(s) waived by Admin`}
            />
          </div>
          <DataTable
            columns={exceptionColumns}
            data={exceptionsQuery.data?.data.rows ?? []}
            rowKey={(r) => `${r.visit_id}-${r.method}`}
            dense
            emptyTitle="No consultation exceptions in this period"
            emptyDescription="Insurance consultation clearances and Admin waivers recorded in this date range will appear here."
          />
        </div>
      ) : null}

      {/* DAILY CASH SUMMARY TAB */}
      {tab === "cash" && dailyCashQuery.data?.data ? (
        <Card>
          <CardHeader>
            <CardTitle>Daily cash summary — {formatClinicDayLabel(clinicToday)}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-md">
            <div className="grid grid-cols-1 gap-lg sm:grid-cols-3">
              <StatCard label="Payments received today" value={formatUGX(dailyCashQuery.data.data.totalIncome)} />
              <StatCard label="Expenses paid today" value={formatUGX(dailyCashQuery.data.data.totalExpenses)} />
              <StatCard label="Net cash position today" value={formatUGX(dailyCashQuery.data.data.netIncome)} />
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Record Expense Modal */}
      <Modal open={expModalOpen} onOpenChange={setExpModalOpen}>
        <ModalContent title="Record clinic expense" description="Log an operational clinic expense in whole UGX.">
          <div className="flex flex-col gap-md">
            <FormField label="Category" htmlFor="re-cat" required>
              <Select value={expCategoryId} onValueChange={setExpCategoryId}>
                <SelectTrigger id="re-cat">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(categoriesQuery.data?.data ?? []).map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Description" htmlFor="re-desc" required>
              <Input id="re-desc" value={expDesc} onChange={(e) => setExpDesc(e.target.value)} placeholder="e.g. Autoclave sterilization pouches" />
            </FormField>
            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              <FormField label="Amount (UGX)" htmlFor="re-amt" required>
                <MoneyInput id="re-amt" value={expAmount} onChange={setExpAmount} />
              </FormField>
              <FormField label="Date" htmlFor="re-date" required>
                <DatePicker id="re-date" value={expDate} onChange={setExpDate} />
              </FormField>
            </div>
            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              <FormField label="Payment method" htmlFor="re-method">
                <Select value={expMethod} onValueChange={(v) => setExpMethod(v as PaymentMethod)}>
                  <SelectTrigger id="re-method"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="mobile_money">Mobile Money</SelectItem>
                    <SelectItem value="card">Card</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Reference" htmlFor="re-ref">
                <Input id="re-ref" value={expRef} onChange={(e) => setExpRef(e.target.value)} placeholder="Receipt / voucher #" />
              </FormField>
            </div>
          </div>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setExpModalOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!expDesc.trim() || expAmount <= 0 || createExpenseMutation.isPending}
              onClick={() => createExpenseMutation.mutate()}
            >
              Save expense
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingExp)}
        onOpenChange={(o) => !o && setDeletingExp(null)}
        title={`Remove expense "${deletingExp?.description ?? ""}"?`}
        description={`This removes the ${formatUGX(deletingExp?.amount ?? 0)} expense entry from financial reports.`}
        confirmLabel="Remove expense"
        destructive
        isLoading={deleteExpenseMutation.isPending}
        onConfirm={() => deletingExp && deleteExpenseMutation.mutate(deletingExp.id)}
      />
    </div>
  );
}
