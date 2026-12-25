import * as React from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Pencil, Plus, Printer, SlidersHorizontal } from "lucide-react";
import {
  billingApi,
  clinicalApi,
  type InsuranceProvider,
  type Invoice,
  type ServiceItem,
  type ServiceItemType,
  type UnsignedInsuranceFormRow,
} from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { formatDate, formatUGX } from "@/lib/formatters";
import { insuranceKeys } from "@/lib/insurance-keys";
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
import { MarkFormSignedModal } from "@/components/billing/insurance-visit-form-card";
import { ProviderFormModal } from "@/components/billing/provider-form-modal";
import { ProviderRulesPanel } from "@/components/billing/provider-rules-panel";
import { invoiceBadgeVariant, invoiceStatusLabel, invoiceTypeLabel } from "@/pages/invoice-detail-page";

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
  const [typeFilter, setTypeFilter] = React.useState("all");
  const [insuredOnly, setInsuredOnly] = React.useState(false);
  const [insuranceSubTab, setInsuranceSubTab] = React.useState<"providers" | "unsigned">("providers");
  const [signingFormRow, setSigningFormRow] = React.useState<UnsignedInsuranceFormRow | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);

  // Add / edit service modal
  const [serviceTypeFilter, setServiceTypeFilter] = React.useState<"all" | ServiceItemType>("all");
  const [svcModalOpen, setSvcModalOpen] = React.useState(false);
  const [editingService, setEditingService] = React.useState<ServiceItem | null>(null);
  const [svcCode, setSvcCode] = React.useState("");
  const [svcName, setSvcName] = React.useState("");
  const [svcCategory, setSvcCategory] = React.useState("Restorative");
  const [svcItemType, setSvcItemType] = React.useState<ServiceItemType>("service");
  const [svcStrength, setSvcStrength] = React.useState("");
  const [svcUnit, setSvcUnit] = React.useState("");
  const [svcPrice, setSvcPrice] = React.useState(100000);
  const [svcOutOfStock, setSvcOutOfStock] = React.useState(false);

  // Add / edit insurer modal & service rules panel
  const [insModalOpen, setInsModalOpen] = React.useState(false);
  const [editingProvider, setEditingProvider] = React.useState<InsuranceProvider | null>(null);
  const [rulesProviderId, setRulesProviderId] = React.useState<number | null>(null);

  const canCreateInvoice = can(user?.role, "billing.create_invoice");
  const canManageCatalog = can(user?.role, "billing.manage_catalog");
  const canToggleStock =
    user?.role === "admin" || user?.role === "accountant" || user?.role === "receptionist";

  const invoicesQuery = useQuery({
    queryKey: [
      "invoices",
      { search, statusFilter, typeFilter, insuredOnly, outstanding: tab === "outstanding" },
    ],
    queryFn: () =>
      billingApi.listInvoices({
        search: search.trim() || undefined,
        status: tab === "outstanding" || statusFilter === "all" ? undefined : statusFilter,
        invoice_type: typeFilter === "all" ? undefined : typeFilter,
        outstanding_only: tab === "outstanding",
        insured_only: tab === "invoices" && insuredOnly ? true : undefined,
        per_page: 50,
      }),
    enabled: tab === "invoices" || tab === "outstanding",
  });

  const unsignedFormsQuery = useQuery({
    queryKey: ["insurance-forms", "unsigned"],
    queryFn: () => billingApi.listUnsignedInsuranceForms(),
    enabled: tab === "insurance" && insuranceSubTab === "unsigned",
  });

  const servicesQuery = useQuery({
    queryKey: ["services"],
    queryFn: () => clinicalApi.listServices(),
    enabled: tab === "services",
  });

  const providersQuery = useQuery({
    queryKey: insuranceKeys.providers(),
    queryFn: () => billingApi.listInsuranceProviders(),
    enabled: tab === "insurance",
  });

  const saveServiceMutation = useMutation({
    mutationFn: () => {
      const payload = {
        code: svcCode.trim(),
        name: svcName.trim(),
        category: svcCategory.trim(),
        item_type: svcItemType,
        strength: svcItemType === "medicine" ? svcStrength.trim() || null : null,
        unit: svcItemType === "medicine" ? svcUnit.trim() || null : null,
        default_price: svcPrice,
        is_active: true,
        out_of_stock: svcItemType === "medicine" ? svcOutOfStock : false,
      };
      return editingService
        ? billingApi.updateService(editingService.id, payload)
        : billingApi.createService(payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["services"] });
      toast({
        variant: "success",
        title: editingService ? "Catalog item updated" : "Item added to price list",
      });
      setSvcModalOpen(false);
      setEditingService(null);
      setSvcCode("");
      setSvcName("");
      setSvcStrength("");
      setSvcUnit("");
      setSvcOutOfStock(false);
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not save item",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const toggleOutOfStockMutation = useMutation({
    mutationFn: ({ id, outOfStock }: { id: number; outOfStock: boolean }) =>
      billingApi.toggleServiceOutOfStock(id, outOfStock),
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ["services"] });
      toast({
        variant: "info",
        title: vars.outOfStock ? "Marked out of stock" : "Marked in stock",
      });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not update stock status",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const toggleCoversConsultationMutation = useMutation({
    mutationFn: ({ id, covers }: { id: number; covers: boolean }) =>
      billingApi.updateInsuranceProvider(id, { covers_consultation: covers }),
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: insuranceKeys.all });
      toast({
        variant: "success",
        title: vars.covers
          ? "Provider now covers consultation fees"
          : "Consultation fee coverage disabled for provider",
      });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not update provider",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const toggleProviderActiveMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: number; isActive: boolean }) =>
      billingApi.updateInsuranceProvider(id, { is_active: isActive }),
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: insuranceKeys.all });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      toast({
        variant: vars.isActive ? "success" : "info",
        title: vars.isActive ? "Insurance provider activated" : "Insurance provider deactivated",
      });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not update provider status",
        description: getPlainErrorMessage(err),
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
      key: "invoice_type",
      header: "Type",
      className: "whitespace-nowrap",
      render: (row) => (
        <div className="flex flex-col items-start gap-xs">
          <Badge variant="neutral">{invoiceTypeLabel(row.invoice_type)}</Badge>
          {row.visit_id ? (
            user?.role === "accountant" ? (
              <span className="font-caption text-caption tabular-nums text-text-secondary">
                Visit #{row.visit_id}
              </span>
            ) : (
              <Link
                to={`/visits/${row.visit_id}/billing`}
                className="font-caption text-caption tabular-nums text-primary hover:underline"
              >
                Visit #{row.visit_id}
              </Link>
            )
          ) : null}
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
      key: "insurer_share",
      header: "Insurer share",
      align: "right",
      className: "whitespace-nowrap",
      render: (row) =>
        row.insurance_amount > 0 ? (
          <div className="flex flex-col items-end">
            <span className="font-body text-body-medium tabular-nums text-primary">
              {formatUGX(row.insurance_amount)}
            </span>
            <Badge variant="scheduled" className="mt-0.5">
              {row.insurance_snapshot?.provider_name ?? row.insurance_provider_name ?? "Insured"}
            </Badge>
          </div>
        ) : (
          <span className="font-body text-body-md tabular-nums text-text-muted">—</span>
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
      header: "Item",
      render: (row) => (
        <div className="flex flex-col">
          <div className="flex flex-wrap items-center gap-xs">
            <span className="font-body text-body-medium text-text-primary">{row.name}</span>
            {row.out_of_stock ? <Badge variant="pending">Out of stock</Badge> : null}
          </div>
          {row.strength || row.unit ? (
            <span className="font-caption text-caption text-text-secondary">
              {[row.strength, row.unit].filter(Boolean).join(" · ")}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "item_type",
      header: "Type",
      className: "whitespace-nowrap",
      render: (row) => {
        const type = row.item_type ?? "service";
        return (
          <Badge variant={type === "medicine" ? "scheduled" : type === "consultation" ? "pending" : "neutral"}>
            {type === "medicine" ? "Medicine" : type === "consultation" ? "Consultation" : "Service"}
          </Badge>
        );
      },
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
    {
      key: "stock",
      header: "Stock",
      className: "whitespace-nowrap",
      render: (row) =>
        (row.item_type ?? "service") === "medicine" ? (
          <label className="inline-flex cursor-pointer items-center gap-xs font-body text-body-md text-text-primary">
            <input
              type="checkbox"
              role="switch"
              aria-label={`Out of stock for ${row.name}`}
              checked={Boolean(row.out_of_stock)}
              disabled={!canToggleStock || toggleOutOfStockMutation.isPending}
              onChange={(e) =>
                toggleOutOfStockMutation.mutate({ id: row.id, outOfStock: e.target.checked })
              }
            />
            <span>{row.out_of_stock ? "Out of stock" : "In stock"}</span>
          </label>
        ) : (
          <span className="font-caption text-caption text-text-muted">—</span>
        ),
    },
    ...(canManageCatalog
      ? [
          {
            key: "action",
            header: "Action",
            align: "right" as const,
            className: "whitespace-nowrap",
            render: (row: ServiceItem) => (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setEditingService(row);
                  setSvcCode(row.code);
                  setSvcName(row.name);
                  setSvcCategory(row.category);
                  setSvcItemType(row.item_type ?? "service");
                  setSvcStrength(row.strength ?? "");
                  setSvcUnit(row.unit ?? "");
                  setSvcPrice(row.default_price ?? 0);
                  setSvcOutOfStock(Boolean(row.out_of_stock));
                  setSvcModalOpen(true);
                }}
              >
                Edit
              </Button>
            ),
          },
        ]
      : []),
  ];

  const filteredServices = React.useMemo(() => {
    const all = servicesQuery.data?.data ?? [];
    if (serviceTypeFilter === "all") return all;
    return all.filter((s) => (s.item_type ?? "service") === serviceTypeFilter);
  }, [servicesQuery.data, serviceTypeFilter]);

  const providerColumns: TableColumn<InsuranceProvider>[] = [
    {
      key: "name",
      header: "Insurance provider",
      render: (row) => (
        <div className="flex flex-col">
          <span className="font-body text-body-medium text-text-primary">{row.name}</span>
          <span className="font-caption text-caption text-text-secondary tabular-nums">
            Co-pay: {row.default_copay_percent ?? 0}%
            {row.covers_medicines === false ? " · Excludes medicines" : " · Covers medicines"}
            {row.payment_terms_days !== null && row.payment_terms_days !== undefined
              ? ` · ${row.payment_terms_days}d terms`
              : ""}
          </span>
        </div>
      ),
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
      key: "covers_consultation",
      header: "Consultation",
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
      header: "Active",
      className: "whitespace-nowrap",
      render: (row) => (
        <label className="inline-flex cursor-pointer items-center gap-xs font-body text-body-md text-text-primary">
          <input
            type="checkbox"
            role="switch"
            aria-label={`Active status for ${row.name}`}
            checked={Boolean(row.is_active)}
            disabled={!canManageCatalog || toggleProviderActiveMutation.isPending}
            onChange={(e) =>
              toggleProviderActiveMutation.mutate({
                id: row.id,
                isActive: e.target.checked,
              })
            }
          />
          <Badge variant={row.is_active ? "paid" : "neutral"}>
            {row.is_active ? "Active" : "Inactive"}
          </Badge>
        </label>
      ),
    },
    {
      key: "action",
      header: "Actions",
      align: "right",
      className: "whitespace-nowrap",
      render: (row) => (
        <div className="inline-flex items-center justify-end gap-xs">
          <Button
            type="button"
            variant={rulesProviderId === row.id ? "primary" : "secondary"}
            size="sm"
            onClick={() =>
              setRulesProviderId((cur) => (cur === row.id ? null : row.id))
            }
          >
            <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>
              Service rules
              {typeof row.service_rules_count === "number" && row.service_rules_count > 0
                ? ` (${row.service_rules_count})`
                : ""}
            </span>
          </Button>
          {canManageCatalog ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setEditingProvider(row);
                setInsModalOpen(true);
              }}
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Edit</span>
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const selectedRulesProvider = React.useMemo(
    () => (providersQuery.data?.data ?? []).find((p) => p.id === rulesProviderId) ?? null,
    [providersQuery.data, rulesProviderId]
  );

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
                <>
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
                        <SelectItem value="abandoned">Closed: patient left</SelectItem>
                        <SelectItem value="void">Void</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="w-40">
                    <Select value={typeFilter} onValueChange={setTypeFilter}>
                      <SelectTrigger aria-label="Filter by invoice type">
                        <SelectValue placeholder="All types" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All types</SelectItem>
                        <SelectItem value="consultation">Consultation</SelectItem>
                        <SelectItem value="treatment">Treatment</SelectItem>
                        <SelectItem value="general">General</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-xs font-body text-body-md text-text-primary">
                    <input
                      type="checkbox"
                      checked={insuredOnly}
                      onChange={(e) => setInsuredOnly(e.target.checked)}
                    />
                    <span>Insured only</span>
                  </label>
                </>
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
          <div className="flex flex-wrap items-center justify-between gap-md">
            <div className="flex flex-wrap items-center gap-md">
              <h2 className="font-title text-section-title text-text-primary">
                Clinic services &amp; medicines price list (UGX)
              </h2>
              <div className="flex items-center gap-xs" role="group" aria-label="Filter price list by item type">
                {(
                  [
                    { value: "all", label: "All" },
                    { value: "service", label: "Services" },
                    { value: "medicine", label: "Medicines" },
                  ] as const
                ).map((opt) => (
                  <Button
                    key={opt.value}
                    type="button"
                    size="sm"
                    variant={serviceTypeFilter === opt.value ? "primary" : "secondary"}
                    aria-pressed={serviceTypeFilter === opt.value}
                    onClick={() => setServiceTypeFilter(opt.value)}
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
            </div>
            {canManageCatalog ? (
              <Button
                variant="primary"
                onClick={() => {
                  setEditingService(null);
                  setSvcCode("");
                  setSvcName("");
                  setSvcCategory("Restorative");
                  setSvcItemType("service");
                  setSvcStrength("");
                  setSvcUnit("");
                  setSvcPrice(100000);
                  setSvcOutOfStock(false);
                  setSvcModalOpen(true);
                }}
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Add item</span>
              </Button>
            ) : null}
          </div>
          <DataTable
            columns={serviceColumns}
            data={filteredServices}
            rowKey={(r) => r.id}
            dense
          />
        </div>
      ) : null}

      {tab === "insurance" ? (
        <div className="flex flex-col gap-lg">
          <div className="flex flex-wrap items-center justify-between gap-md">
            <div className="flex items-center gap-xs" role="tablist" aria-label="Insurance sections">
              <Button
                type="button"
                role="tab"
                size="sm"
                aria-selected={insuranceSubTab === "providers"}
                variant={insuranceSubTab === "providers" ? "primary" : "secondary"}
                onClick={() => setInsuranceSubTab("providers")}
              >
                Providers
              </Button>
              <Button
                type="button"
                role="tab"
                size="sm"
                aria-selected={insuranceSubTab === "unsigned"}
                variant={insuranceSubTab === "unsigned" ? "primary" : "secondary"}
                onClick={() => setInsuranceSubTab("unsigned")}
              >
                Unsigned forms
                {unsignedFormsQuery.data?.meta.count ? ` (${unsignedFormsQuery.data.meta.count})` : ""}
              </Button>
            </div>
            {insuranceSubTab === "providers" && canManageCatalog ? (
              <Button
                variant="primary"
                onClick={() => {
                  setEditingProvider(null);
                  setInsModalOpen(true);
                }}
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Add provider</span>
              </Button>
            ) : null}
          </div>

          {insuranceSubTab === "providers" ? (
            <>
              <DataTable
                columns={providerColumns}
                data={providersQuery.data?.data ?? []}
                rowKey={(r) => r.id}
                dense
              />
              {selectedRulesProvider ? (
                <ProviderRulesPanel
                  provider={selectedRulesProvider}
                  canManage={canManageCatalog}
                  onClose={() => setRulesProviderId(null)}
                />
              ) : null}
            </>
          ) : (
            <div className="overflow-x-auto rounded border border-border bg-surface">
              {(unsignedFormsQuery.data?.data ?? []).length === 0 ? (
                <div className="p-xl text-center">
                  <p className="font-body text-body-medium text-text-primary">
                    No unsigned insurance visit forms
                  </p>
                  <p className="mt-xs font-caption text-caption text-text-secondary">
                    All insured visits with claim amounts have signed forms on file.
                  </p>
                </div>
              ) : (
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-border bg-surface-subtle">
                      <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Visit date</th>
                      <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Patient</th>
                      <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Insurer</th>
                      <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Insurer share</th>
                      <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Form status</th>
                      <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Waiting</th>
                      <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(unsignedFormsQuery.data?.data ?? []).map((row) => {
                      const apiBase = (import.meta.env.VITE_API_BASE_URL ?? "/api/v1").replace(/\/+$/, "");
                      const canMarkSigned = user?.role === "admin" || user?.role === "receptionist";
                      return (
                        <tr key={row.visit_id}>
                          <td className="whitespace-nowrap px-md py-sm font-body text-body-md tabular-nums text-text-secondary">
                            {formatDate(row.visit_date)}
                          </td>
                          <td className="px-md py-sm">
                            <Link
                              to={`/patients/${row.patient_id}`}
                              className="font-body text-body-medium text-primary hover:underline"
                            >
                              {row.patient_name}
                            </Link>
                            <div className="font-caption text-caption tabular-nums text-text-secondary">
                              {row.patient_number} · Visit #{row.visit_id}
                            </div>
                          </td>
                          <td className="px-md py-sm font-body text-body-md text-text-primary">
                            <div>{row.insurance_provider_name}</div>
                            {row.member_number ? (
                              <div className="font-caption text-caption tabular-nums text-text-secondary">
                                #{row.member_number}
                              </div>
                            ) : null}
                          </td>
                          <td className="whitespace-nowrap px-md py-sm text-right font-body text-body-medium tabular-nums text-text-primary">
                            {formatUGX(row.insurer_amount)}
                          </td>
                          <td className="whitespace-nowrap px-md py-sm">
                            <Badge variant={row.form_status === "pending_signature" ? "pending" : "neutral"}>
                              {row.form_status === "pending_signature" ? "Awaiting signature" : "Not printed"}
                            </Badge>
                            {row.form_number ? (
                              <div className="mt-0.5 font-caption text-caption tabular-nums text-text-secondary">
                                {row.form_number}
                              </div>
                            ) : null}
                          </td>
                          <td className="whitespace-nowrap px-md py-sm text-right font-body text-body-md tabular-nums text-text-secondary">
                            {row.days_waiting}d
                          </td>
                          <td className="whitespace-nowrap px-md py-sm text-right">
                            <div className="inline-flex items-center justify-end gap-xs">
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                asChild
                                onClick={() => {
                                  setTimeout(() => {
                                    queryClient.invalidateQueries({ queryKey: ["insurance-forms"] });
                                  }, 800);
                                }}
                              >
                                <a
                                  href={`${apiBase}/visits/${row.visit_id}/insurance-form/pdf`}
                                  target="_blank"
                                  rel="noopener"
                                >
                                  <Printer className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                  <span>Print</span>
                                </a>
                              </Button>
                              {canMarkSigned && row.form_status === "pending_signature" ? (
                                <Button
                                  type="button"
                                  variant="primary"
                                  size="sm"
                                  onClick={() => setSigningFormRow(row)}
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                  <span>Mark signed</span>
                                </Button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {signingFormRow ? (
            <MarkFormSignedModal
              open={Boolean(signingFormRow)}
              onOpenChange={(open) => !open && setSigningFormRow(null)}
              visitId={signingFormRow.visit_id}
              patientName={signingFormRow.patient_name}
              formNumber={signingFormRow.form_number}
            />
          ) : null}
        </div>
      ) : null}

      <CreateInvoiceModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(inv) => navigate(`/billing/invoices/${inv.id}`)}
      />

      {/* Add / Edit Service or Medicine Modal */}
      <Modal
        open={svcModalOpen}
        onOpenChange={(open) => {
          setSvcModalOpen(open);
          if (!open) setEditingService(null);
        }}
      >
        <ModalContent
          title={editingService ? "Edit price list item" : "Add price list item"}
          description="Manage clinical services and clinic-supplied medicines (UGX)."
        >
          <div className="flex flex-col gap-md">
            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              <FormField label="Item type" htmlFor="as-type" required>
                <Select
                  value={svcItemType}
                  onValueChange={(v) => setSvcItemType(v as ServiceItemType)}
                >
                  <SelectTrigger id="as-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="service">Clinical service</SelectItem>
                    <SelectItem value="medicine">Medicine</SelectItem>
                    {editingService?.item_type === "consultation" ? (
                      <SelectItem value="consultation">Consultation</SelectItem>
                    ) : null}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Code" htmlFor="as-code" required>
                <Input id="as-code" value={svcCode} onChange={(e) => setSvcCode(e.target.value)} placeholder="e.g. REST-02 or MED-11" />
              </FormField>
            </div>
            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              <FormField label="Name" htmlFor="as-name" required>
                <Input id="as-name" value={svcName} onChange={(e) => setSvcName(e.target.value)} placeholder="e.g. Amoxicillin or Glass ionomer filling" />
              </FormField>
              <FormField label="Category" htmlFor="as-cat" required>
                <Input id="as-cat" value={svcCategory} onChange={(e) => setSvcCategory(e.target.value)} />
              </FormField>
            </div>
            {svcItemType === "medicine" ? (
              <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                <FormField label="Strength" htmlFor="as-strength">
                  <Input id="as-strength" value={svcStrength} onChange={(e) => setSvcStrength(e.target.value)} placeholder="e.g. 500mg or 0.2%" />
                </FormField>
                <FormField label="Unit" htmlFor="as-unit">
                  <Input id="as-unit" value={svcUnit} onChange={(e) => setSvcUnit(e.target.value)} placeholder="e.g. tablet, capsule, bottle" />
                </FormField>
              </div>
            ) : null}
            <FormField label="Default price (UGX)" htmlFor="as-price" required>
              <MoneyInput id="as-price" value={svcPrice} onChange={setSvcPrice} />
            </FormField>
            {svcItemType === "medicine" ? (
              <label className="inline-flex cursor-pointer items-center gap-sm font-body text-body-md text-text-primary">
                <input
                  type="checkbox"
                  checked={svcOutOfStock}
                  onChange={(e) => setSvcOutOfStock(e.target.checked)}
                />
                <span>Currently out of stock</span>
              </label>
            ) : null}
          </div>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setSvcModalOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!svcCode.trim() || !svcName.trim() || saveServiceMutation.isPending}
              onClick={() => saveServiceMutation.mutate()}
            >
              {saveServiceMutation.isPending ? "Saving..." : "Save item"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <ProviderFormModal
        open={insModalOpen}
        onOpenChange={(open) => {
          setInsModalOpen(open);
          if (!open) setEditingProvider(null);
        }}
        provider={editingProvider}
      />
    </div>
  );
}
