import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Plus, X } from "lucide-react";
import { patientsApi, type Patient } from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { calculateAge, formatDate, formatUGX } from "@/lib/formatters";
import { can } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/search-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable, type SortState, type TableColumn } from "@/components/ui/table";
import { PatientSummary, type SummaryTileKey } from "@/components/patients/patient-summary";

export function PatientsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [search, setSearch] = React.useState("");
  const [selectedBalance, setSelectedBalance] = React.useState<"all" | "gt0" | "clear">("all");
  const [lastVisitFilter, setLastVisitFilter] = React.useState<"any" | "30d" | "6m">("any");
  const [recallFilter, setRecallFilter] = React.useState<"all" | "due">("all");
  const [upcomingFilter, setUpcomingFilter] = React.useState<"all" | "none">("all");
  const [insuranceFilter, setInsuranceFilter] = React.useState<"all" | "insured" | "self_pay">("all");
  const [registeredFilter, setRegisteredFilter] = React.useState<"all" | "this_month">("all");
  const [sort, setSort] = React.useState<SortState>({ key: "name", direction: "asc" });
  const [page, setPage] = React.useState(1);

  const role = user?.role;
  const canViewBilling = can(role, "billing.view");
  const isAccountant = role === "accountant";
  const isDentist = role === "dentist";
  const balanceFilter = canViewBilling ? selectedBalance : "all";
  const canCreate = can(role, "patients.create");
  const sortKey = !canViewBilling && sort.key === "outstanding_balance" ? "name" : sort.key;
  const sortParam = sort.direction === "desc" ? `-${sortKey}` : sortKey;

  const patientsQuery = useQuery({
    queryKey: [
      "patients",
      {
        search,
        balanceFilter,
        lastVisitFilter,
        recallFilter,
        upcomingFilter,
        insuranceFilter,
        registeredFilter,
        sortParam,
        page,
      },
    ],
    queryFn: () =>
      patientsApi.list({
        search: search.trim() || undefined,
        balance: balanceFilter,
        last_visit: isAccountant ? undefined : lastVisitFilter,
        recall: isAccountant || recallFilter === "all" ? undefined : recallFilter,
        upcoming: isAccountant || upcomingFilter === "all" ? undefined : upcomingFilter,
        insurance: isDentist || insuranceFilter === "all" ? undefined : insuranceFilter,
        registered: registeredFilter === "all" ? undefined : registeredFilter,
        sort: sortParam,
        page,
        per_page: 12,
      }),
  });

  const resetSegmentFilters = () => {
    setSelectedBalance("all");
    setLastVisitFilter("any");
    setRecallFilter("all");
    setUpcomingFilter("all");
    setInsuranceFilter("all");
    setRegisteredFilter("all");
  };

  const handleClearFilters = () => {
    setSearch("");
    resetSegmentFilters();
    setPage(1);
  };

  const activeTile: SummaryTileKey | null = React.useMemo(() => {
    if (registeredFilter === "this_month" && selectedBalance === "all" && recallFilter === "all" && upcomingFilter === "all" && insuranceFilter === "all") {
      return "registered_this_month";
    }
    if (selectedBalance === "gt0" && registeredFilter === "all" && recallFilter === "all" && upcomingFilter === "all" && insuranceFilter === "all") {
      return "outstanding_balance";
    }
    if (recallFilter === "due" && selectedBalance === "all" && registeredFilter === "all" && upcomingFilter === "all" && insuranceFilter === "all") {
      return "due_for_recall";
    }
    if (upcomingFilter === "none" && selectedBalance === "all" && registeredFilter === "all" && recallFilter === "all" && insuranceFilter === "all") {
      return "no_upcoming";
    }
    if (insuranceFilter === "insured" && selectedBalance === "all" && registeredFilter === "all" && recallFilter === "all" && upcomingFilter === "all") {
      return "insured";
    }
    return null;
  }, [registeredFilter, selectedBalance, recallFilter, upcomingFilter, insuranceFilter]);

  const handleSelectTile = (tile: SummaryTileKey) => {
    const isSame = activeTile === tile;
    resetSegmentFilters();
    setPage(1);
    if (isSame) return;

    if (tile === "registered_this_month") setRegisteredFilter("this_month");
    if (tile === "outstanding_balance") setSelectedBalance("gt0");
    if (tile === "due_for_recall") setRecallFilter("due");
    if (tile === "no_upcoming") setUpcomingFilter("none");
    if (tile === "insured") setInsuranceFilter("insured");
  };

  const activeFilterChips = React.useMemo(() => {
    const chips: string[] = [];
    if (registeredFilter === "this_month") chips.push("Registered this month");
    if (balanceFilter === "gt0") chips.push("With outstanding balance");
    if (balanceFilter === "clear") chips.push("Balance cleared");
    if (!isAccountant && recallFilter === "due") chips.push("Due for recall");
    if (!isAccountant && upcomingFilter === "none") chips.push("No upcoming appointment");
    if (!isDentist && insuranceFilter === "insured") chips.push("Insured");
    if (!isDentist && insuranceFilter === "self_pay") chips.push("Self-pay");
    if (!isAccountant && lastVisitFilter === "30d") chips.push("Visited in last 30 days");
    if (!isAccountant && lastVisitFilter === "6m") chips.push("Visited in last 6 months");
    return chips;
  }, [
    registeredFilter,
    balanceFilter,
    isAccountant,
    isDentist,
    recallFilter,
    upcomingFilter,
    insuranceFilter,
    lastVisitFilter,
  ]);

  const columns: TableColumn<Patient>[] = [
    {
      key: "patient_number",
      header: "Patient No.",
      sortable: true,
      className: "whitespace-nowrap",
      render: (row) => (
        <span className="font-body text-body-medium tabular-nums text-text-secondary">
          {row.patient_number}
        </span>
      ),
    },
    {
      key: "name",
      header: "Name",
      sortable: true,
      className: "whitespace-nowrap",
      render: (row) => (
        <Link
          to={`/patients/${row.id}`}
          className="font-body text-body-medium text-text-primary hover:text-primary hover:underline"
        >
          {row.full_name}
        </Link>
      ),
    },
    {
      key: "phone",
      header: "Phone",
      className: "whitespace-nowrap",
      render: (row) => (
        <span className="font-body text-body-md tabular-nums text-text-secondary">{row.phone}</span>
      ),
    },
    {
      key: "age",
      header: "Age",
      className: "whitespace-nowrap",
      render: (row) => {
        const age = calculateAge(row.date_of_birth, new Date());
        return (
          <span className="font-body text-body-md tabular-nums text-text-primary">
            {age ?? "—"}
          </span>
        );
      },
    },
    {
      key: "last_visit_at",
      header: "Last visit",
      sortable: true,
      className: "whitespace-nowrap",
      render: (row) => (
        <span className="font-body text-body-md tabular-nums text-text-secondary">
          {formatDate(row.last_visit_at)}
        </span>
      ),
    },
    {
      key: "outstanding_balance",
      header: "Outstanding balance",
      sortable: true,
      align: "right",
      className: "whitespace-nowrap",
      render: (row) => (
        <span
          className={
            (row.outstanding_balance ?? 0) > 0
              ? "font-body text-body-medium tabular-nums text-status-overdue-text"
              : "font-body text-body-md tabular-nums text-text-secondary"
          }
        >
          {formatUGX(row.outstanding_balance ?? 0)}
        </span>
      ),
    },
    {
      key: "action",
      header: "Action",
      align: "right",
      className: "whitespace-nowrap",
      render: (row) => (
        <Button variant="secondary" size="sm" asChild>
          <Link to={`/patients/${row.id}`}>View</Link>
        </Button>
      ),
    },
  ];

  const hasFilters = Boolean(search.trim() || activeFilterChips.length > 0);

  return (
    <div className="flex flex-col gap-lg">
      {/* Patient summary tiles & collapsed Breakdown panel */}
      <PatientSummary activeTile={activeTile} onSelectTile={handleSelectTile} />

      {/* Golden-screen toolbar matching docs/design/screens/patients/code.html */}
      <div className="flex flex-col justify-between gap-md xl:flex-row xl:items-center">
        <div className="flex flex-1 flex-wrap items-center gap-sm">
          <SearchInput
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            label="Filter patients"
            placeholder="Name, phone (+256...) or TD-000123"
            className="w-full sm:w-72"
          />

          {canViewBilling ? (
            <div className="w-48">
              <Select
                value={balanceFilter}
                onValueChange={(val) => {
                  setSelectedBalance(val as "all" | "gt0" | "clear");
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Balance filter">
                  <SelectValue placeholder="All balances" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All balances</SelectItem>
                  <SelectItem value="gt0">With outstanding balance</SelectItem>
                  <SelectItem value="clear">Balance cleared</SelectItem>
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {!isAccountant ? (
            <>
              <div className="w-44">
                <Select
                  value={lastVisitFilter}
                  onValueChange={(val) => {
                    setLastVisitFilter(val as "any" | "30d" | "6m");
                    setPage(1);
                  }}
                >
                  <SelectTrigger aria-label="Last visit filter">
                    <SelectValue placeholder="Last visit: Any" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">Last visit: Any</SelectItem>
                    <SelectItem value="30d">Last 30 days</SelectItem>
                    <SelectItem value="6m">Last 6 months</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="w-44">
                <Select
                  value={upcomingFilter}
                  onValueChange={(val) => {
                    setUpcomingFilter(val as "all" | "none");
                    setPage(1);
                  }}
                >
                  <SelectTrigger aria-label="Upcoming appointment filter">
                    <SelectValue placeholder="Upcoming: Any" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Upcoming: Any</SelectItem>
                    <SelectItem value="none">No upcoming appt</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </>
          ) : null}

          {!isDentist ? (
            <div className="w-40">
              <Select
                value={insuranceFilter}
                onValueChange={(val) => {
                  setInsuranceFilter(val as "all" | "insured" | "self_pay");
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Insurance filter">
                  <SelectValue placeholder="Insurance: All" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Insurance: All</SelectItem>
                  <SelectItem value="insured">Insured</SelectItem>
                  <SelectItem value="self_pay">Self-pay</SelectItem>
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="w-44">
            <Select
              value={registeredFilter}
              onValueChange={(val) => {
                setRegisteredFilter(val as "all" | "this_month");
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Registered filter">
                <SelectValue placeholder="Registered: All" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Registered: All</SelectItem>
                <SelectItem value="this_month">This month</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {canCreate ? (
          <Button variant="primary" onClick={() => navigate("/patients/new")} className="shrink-0">
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Register patient</span>
          </Button>
        ) : null}
      </div>

      {/* Active filter chip with Clear button */}
      {activeFilterChips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-sm">
          {activeFilterChips.map((chip) => (
            <span
              key={chip}
              className="inline-flex items-center gap-xs rounded border border-primary/30 bg-primary-tint px-md py-xs font-label text-label-sm text-primary-tint-text"
            >
              <span>{chip}</span>
            </span>
          ))}
          <Button type="button" variant="ghost" size="sm" onClick={handleClearFilters}>
            <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Clear</span>
          </Button>
        </div>
      ) : null}

      {patientsQuery.isError ? (
        <div
          role="alert"
          className="flex items-center gap-sm rounded border border-alert-danger-border bg-alert-danger-bg px-lg py-md font-body text-body-md text-alert-danger-text"
        >
          <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{getPlainErrorMessage(patientsQuery.error, "Could not load patients.")}</span>
        </div>
      ) : null}

      {patientsQuery.isLoading ? (
        <div className="rounded border border-border bg-surface p-2xl text-center font-body text-body-md text-text-secondary">
          Loading patient directory...
        </div>
      ) : (
        <DataTable
          columns={canViewBilling ? columns : columns.filter((column) => column.key !== "outstanding_balance")}
          data={patientsQuery.data?.data ?? []}
          rowKey={(r) => r.id}
          sort={sort}
          onSortChange={(next) => {
            setSort(next);
            setPage(1);
          }}
          dense
          pagination={
            patientsQuery.data
              ? {
                  page: patientsQuery.data.meta.current_page,
                  perPage: patientsQuery.data.meta.per_page,
                  total: patientsQuery.data.meta.total,
                  onPageChange: setPage,
                  itemLabel: "patients",
                }
              : undefined
          }
          emptyTitle="No patients found"
          emptyDescription={
            hasFilters
              ? "No patient records match your search or filter criteria."
              : "Register your first patient to begin recording visits and appointments."
          }
          emptyAction={
            hasFilters ? (
              <Button variant="secondary" onClick={handleClearFilters}>
                Clear filters
              </Button>
            ) : canCreate ? (
              <Button variant="primary" onClick={() => navigate("/patients/new")}>
                <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Register patient</span>
              </Button>
            ) : undefined
          }
        />
      )}
    </div>
  );
}
