import * as React from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { billingApi, clinicalApi, type InsuranceProvider, type Invoice, type ServiceItem } from "@/api";
import { useAuth } from "@/context/auth-context";
import { formatDate, formatUGX } from "@/lib/formatters";
import { can } from "@/lib/permissions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";
import { MoneyInput } from "@/components/ui/money-input";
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
import { useToast } from "@/components/ui/toast";
import { CreateInvoiceModal } from "@/components/billing/create-invoice-modal";
import { invoiceBadgeVariant, invoiceStatusLabel } from "@/pages/invoice-detail-page";

export function BillingPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [params] = useSearchParams();
  const initialTab = params.get("tab");
  const [tab, setTab] = React.useState(
    initialTab === "insurance" || initialTab === "services" || initialTab === "outstanding"
      ? initialTab
      : "invoices"
  );
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [createOpen, setCreateOpen] = React.useState(false);

  // Add service modal
  const [svcModalOpen, setSvcModalOpen] = React.useState(false);
  const [svcCode, setSvcCode] = React.useState("");
  const [svcName, setSvcName] = React.useState("");
  const [svcCategory, setSvcCategory] = React.useState("Restorative");
  const [svcPrice, setSvcPrice] = React.useState(100000);

  // Add insurer modal
  const [insModalOpen, setInsModalOpen] = React.useState(false);
  const [insName, setInsName] = React.useState("");
  const [insContact, setInsContact] = React.useState("+256 ");
  const [insNotes, setInsNotes] = React.useState("");
  const [insCoversConsultation, setInsCoversConsultation] = React.useState(true);

  const canCreateInvoice = can(user?.role, "billing.create_invoice");
  const canManageCatalog = can(user?.role, "billing.manage_catalog");

  const invoicesQuery = useQuery({
    queryKey: ["invoices", { search, statusFilter, outstanding: tab === "outstanding" }],
    queryFn: () =>
      billingApi.listInvoices({
        search: search.trim() || undefined,
        status: tab === "outstanding" ? "all" : statusFilter,
        outstanding_only: tab === "outstanding",
        per_page: 50,
      }),
    enabled: tab === "invoices" || tab === "outstanding",
  });

  const servicesQuery = useQuery({
    queryKey: ["services"],
    queryFn: () => clinicalApi.listServices(),
    enabled: tab === "services",
  });

  const providersQuery = useQuery({
    queryKey: ["insurance-providers"],
    queryFn: () => billingApi.listInsuranceProviders(),
    enabled: tab === "insurance",
  });

  const addServiceMutation = useMutation({
    mutationFn: () =>
      billingApi.createService({
        code: svcCode,
        name: svcName,
        category: svcCategory,
        default_price: svcPrice,
        is_active: true,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["services"] });
      toast({ variant: "success", title: "Service added to price list" });
      setSvcModalOpen(false);
      setSvcCode("");
      setSvcName("");
    },
  });

  const addProviderMutation = useMutation({
    mutationFn: () =>
      billingApi.createInsuranceProvider({
        name: insName,
        contact: insContact,
        notes: insNotes || null,
        is_active: true,
        covers_consultation: insCoversConsultation,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["insurance-providers"] });
      toast({ variant: "success", title: "Insurance provider added" });
      setInsModalOpen(false);
      setInsName("");
      setInsNotes("");
      setInsCoversConsultation(true);
    },
  });

  const toggleCoversConsultationMutation = useMutation({
    mutationFn: ({ id, covers }: { id: number; covers: boolean }) =>
      billingApi.updateInsuranceProvider(id, { covers_consultation: covers }),
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ["insurance-providers"] });
      toast({
        variant: "success",
        title: vars.covers
          ? "Provider now covers consultation fees"
          : "Consultation fee coverage disabled for provider",
      });
    },
  });

  const invoiceColumns: TableColumn<Invoice>[] = [
    {
      key: "invoice_number",
      header: "Invoice No.",
      className: "whitespace-nowrap",
      render: (row) => (
        <Link
          to={`/billing/invoices/${row.id}`}
          className="font-body text-body-medium tabular-nums text-primary hover:underline"
        >
          {row.invoice_number}
        </Link>
      ),
    },
    {
      key: "patient",
      header: "Patient",
      className: "whitespace-nowrap",
      render: (row) => (
        <div className="flex flex-col">
          <Link
            to={`/patients/${row.patient_id}`}
            className="font-body text-body-medium text-text-primary hover:text-primary hover:underline"
          >
            {row.patient_name}
          </Link>
          <span className="font-caption text-caption tabular-nums text-text-secondary">
            {row.patient_number}
          </span>
        </div>
      ),
    },
    {
      key: "issued_at",
      header: "Issued",
      className: "whitespace-nowrap",
      render: (row) => (
        <span className="font-body text-body-md tabular-nums text-text-secondary">
          {formatDate(row.issued_at)}
        </span>
      ),
    },
    {
      key: "total",
      header: "Patient total",
      align: "right",
      className: "whitespace-nowrap",
      render: (row) => (
        <span className="font-body text-body-md tabular-nums text-text-primary">
          {formatUGX(row.total)}
        </span>
      ),
    },
    {
      key: "balance",
      header: "Balance due",
      align: "right",
      className: "whitespace-nowrap",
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
      key: "status",
      header: "Status",
      className: "whitespace-nowrap",
      render: (row) => (
        <Badge variant={invoiceBadgeVariant(row.status)}>
          {invoiceStatusLabel(row.status)}
        </Badge>
      ),
    },
    {
      key: "action",
      header: "Action",
      align: "right",
      className: "whitespace-nowrap",
      render: (row) => (
        <Button variant="secondary" size="sm" asChild>
          <Link to={`/billing/invoices/${row.id}`}>View</Link>
        </Button>
      ),
    },
  ];

  const serviceColumns: TableColumn<ServiceItem>[] = [
    {
      key: "code",
      header: "Code",
      className: "whitespace-nowrap",
      render: (row) => (
        <span className="font-body text-body-medium tabular-nums text-text-secondary">
          {row.code}
        </span>
      ),
    },
    {
      key: "name",
      header: "Service",
      render: (row) => <span className="font-body text-body-medium text-text-primary">{row.name}</span>,
    },
    {
      key: "category",
      header: "Category",
      render: (row) => <Badge variant="neutral">{row.category}</Badge>,
    },
    {
      key: "price",
      header: "Default price",
      align: "right",
      className: "whitespace-nowrap",
      render: (row) => (
        <span className="font-body text-body-medium tabular-nums text-text-primary">
          {formatUGX(row.default_price ?? 0)}
        </span>
      ),
    },
  ];

  const providerColumns: TableColumn<InsuranceProvider>[] = [
    {
      key: "name",
      header: "Insurance provider",
      render: (row) => <span className="font-body text-body-medium text-text-primary">{row.name}</span>,
    },
    {
      key: "contact",
      header: "Contact",
      className: "whitespace-nowrap",
      render: (row) => (
        <span className="font-body text-body-md tabular-nums text-text-secondary">
          {row.contact}
        </span>
      ),
    },
    {
      key: "notes",
      header: "Coverage notes",
      render: (row) => (
        <span className="font-body text-body-md text-text-secondary">{row.notes || "—"}</span>
      ),
    },
    {
      key: "covers_consultation",
      header: "Covers consultation",
      className: "whitespace-nowrap",
      render: (row) => (
        <label className="inline-flex cursor-pointer items-center gap-xs font-body text-body-md text-text-primary">
          <input
            type="checkbox"
            role="switch"
            aria-label={`Covers consultation for ${row.name}`}
            checked={row.covers_consultation ?? true}
            disabled={!canManageCatalog || toggleCoversConsultationMutation.isPending}
            onChange={(e) =>
              toggleCoversConsultationMutation.mutate({
                id: row.id,
                covers: e.target.checked,
              })
            }
          />
          <span>{(row.covers_consultation ?? true) ? "Yes" : "No"}</span>
        </label>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => <Badge variant={row.is_active ? "paid" : "neutral"}>{row.is_active ? "Active" : "Inactive"}</Badge>,
    },
  ];

  return (
    <div className="flex flex-col gap-lg">
      <div className="rounded border border-border bg-surface px-xl pt-sm">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="-mx-xl px-xl">
            <TabsTrigger value="invoices">Invoices</TabsTrigger>
            <TabsTrigger value="outstanding">Outstanding balances</TabsTrigger>
            <TabsTrigger value="services">Services price list</TabsTrigger>
            <TabsTrigger value="insurance">Insurance providers</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {(tab === "invoices" || tab === "outstanding") ? (
        <>
          <div className="flex flex-col justify-between gap-md md:flex-row md:items-center">
            <div className="flex flex-1 flex-wrap items-center gap-md">
              <SearchInput
                value={search}
                onChange={setSearch}
                label="Search invoices"
                placeholder="Invoice No., patient name or TD-..."
                className="w-full sm:w-80"
              />
              {tab === "invoices" ? (
                <div className="w-44">
                  <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger aria-label="Filter by invoice status">
                      <SelectValue placeholder="All statuses" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All statuses</SelectItem>
                      <SelectItem value="issued">Issued</SelectItem>
                      <SelectItem value="partially_paid">Partially paid</SelectItem>
                      <SelectItem value="paid">Paid</SelectItem>
                      <SelectItem value="void">Void</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
            </div>

            {canCreateInvoice ? (
              <Button variant="primary" onClick={() => setCreateOpen(true)} className="shrink-0">
                <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Create invoice</span>
              </Button>
            ) : null}
          </div>

          <DataTable
            columns={invoiceColumns}
            data={invoicesQuery.data?.data ?? []}
            rowKey={(r) => r.id}
            dense
            emptyTitle={
              tab === "outstanding" ? "No outstanding balances" : "No invoices found"
            }
            emptyDescription={
              tab === "outstanding"
                ? "All patient invoices have been settled."
                : "Create an invoice from a completed treatment plan or clinic services."
            }
          />
        </>
      ) : null}

      {tab === "services" ? (
        <div className="flex flex-col gap-md">
          <div className="flex items-center justify-between">
            <h2 className="font-title text-section-title text-text-primary">
              Clinic services price list (UGX)
            </h2>
            {canManageCatalog ? (
              <Button variant="primary" onClick={() => setSvcModalOpen(true)}>
                <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Add service</span>
              </Button>
            ) : null}
          </div>
          <DataTable
            columns={serviceColumns}
            data={servicesQuery.data?.data ?? []}
            rowKey={(r) => r.id}
            dense
          />
        </div>
      ) : null}

      {tab === "insurance" ? (
        <div className="flex flex-col gap-md">
          <div className="flex items-center justify-between">
            <h2 className="font-title text-section-title text-text-primary">
              Insurance providers
            </h2>
            {canManageCatalog ? (
              <Button variant="primary" onClick={() => setInsModalOpen(true)}>
                <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Add provider</span>
              </Button>
            ) : null}
          </div>
          <DataTable
            columns={providerColumns}
            data={providersQuery.data?.data ?? []}
            rowKey={(r) => r.id}
            dense
          />
        </div>
      ) : null}

      <CreateInvoiceModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(inv) => navigate(`/billing/invoices/${inv.id}`)}
      />

      {/* Add Service Modal */}
      <Modal open={svcModalOpen} onOpenChange={setSvcModalOpen}>
        <ModalContent title="Add clinic service" description="Add a procedure to the clinic UGX price list.">
          <div className="flex flex-col gap-md">
            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              <FormField label="Service code" htmlFor="as-code" required>
                <Input id="as-code" value={svcCode} onChange={(e) => setSvcCode(e.target.value)} placeholder="e.g. REST-02" />
              </FormField>
              <FormField label="Category" htmlFor="as-cat" required>
                <Input id="as-cat" value={svcCategory} onChange={(e) => setSvcCategory(e.target.value)} />
              </FormField>
            </div>
            <FormField label="Service name" htmlFor="as-name" required>
              <Input id="as-name" value={svcName} onChange={(e) => setSvcName(e.target.value)} placeholder="e.g. Glass ionomer filling" />
            </FormField>
            <FormField label="Default price (UGX)" htmlFor="as-price" required>
              <MoneyInput id="as-price" value={svcPrice} onChange={setSvcPrice} />
            </FormField>
          </div>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setSvcModalOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={!svcCode.trim() || !svcName.trim()} onClick={() => addServiceMutation.mutate()}>Save service</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Add Insurance Provider Modal */}
      <Modal open={insModalOpen} onOpenChange={setInsModalOpen}>
        <ModalContent title="Add insurance provider" description="Register an insurer accepted by Trust Dental.">
          <div className="flex flex-col gap-md">
            <FormField label="Provider name" htmlFor="ip-name" required>
              <Input id="ip-name" value={insName} onChange={(e) => setInsName(e.target.value)} placeholder="e.g. ICEA Lion Health" />
            </FormField>
            <FormField label="Contact phone" htmlFor="ip-contact">
              <Input id="ip-contact" value={insContact} onChange={(e) => setInsContact(e.target.value)} />
            </FormField>
            <FormField label="Coverage notes" htmlFor="ip-notes">
              <Input id="ip-notes" value={insNotes} onChange={(e) => setInsNotes(e.target.value)} placeholder="Pre-auth rules or billing contact" />
            </FormField>
            <label className="inline-flex cursor-pointer items-center gap-sm font-body text-body-md text-text-primary">
              <input
                type="checkbox"
                checked={insCoversConsultation}
                onChange={(e) => setInsCoversConsultation(e.target.checked)}
              />
              <span>Covers consultation fees</span>
            </label>
          </div>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setInsModalOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={!insName.trim()} onClick={() => addProviderMutation.mutate()}>Save provider</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
