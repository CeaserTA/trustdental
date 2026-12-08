import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Plus } from "lucide-react";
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
import { PatientFormModal } from "@/components/patients/patient-form-modal";

export function PatientsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [search, setSearch] = React.useState("");
  const [balanceFilter, setBalanceFilter] = React.useState<"all" | "outstanding" | "clear">("all");
  const [lastVisitFilter, setLastVisitFilter] = React.useState<"any" | "30d" | "6m">("any");
  const [sort, setSort] = React.useState<SortState>({ key: "name", direction: "asc" });
  const [page, setPage] = React.useState(1);
  const [registerOpen, setRegisterOpen] = React.useState(false);

  const canCreate = can(user?.role, "patients.create");
  const sortParam = sort.direction === "desc" ? `-${sort.key}` : sort.key;

  const patientsQuery = useQuery({
    queryKey: ["patients", { search, balanceFilter, lastVisitFilter, sortParam, page }],
    queryFn: () =>
      patientsApi.list({
        search: search.trim() || undefined,
        balance: balanceFilter,
        last_visit: lastVisitFilter,
        sort: sortParam,
        page,
        per_page: 12,
      }),
  });

  const handleClearFilters = () => {
    setSearch("");
    setBalanceFilter("all");
    setLastVisitFilter("any");
    setPage(1);
  };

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
        const age = calculateAge(row.date_of_birth, new Date("2026-12-08T12:00:00+03:00"));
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
            row.outstanding_balance > 0
              ? "font-body text-body-medium tabular-nums text-status-overdue-text"
              : "font-body text-body-md tabular-nums text-text-secondary"
          }
        >
          {formatUGX(row.outstanding_balance)}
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

  const hasFilters = Boolean(search.trim() || balanceFilter !== "all" || lastVisitFilter !== "any");

  return (
    <div className="flex flex-col gap-lg">
      {/* Golden-screen toolbar matching docs/design/screens/patients/code.html */}
      <div className="flex flex-col justify-between gap-md md:flex-row md:items-center">
        <div className="flex flex-1 flex-wrap items-center gap-md">
          <SearchInput
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            label="Filter patients"
            placeholder="Name, phone (+256...) or TD-000123"
            className="w-full sm:w-80"
          />

          <div className="w-52">
            <Select
              value={balanceFilter}
              onValueChange={(val) => {
                setBalanceFilter(val as "all" | "outstanding" | "clear");
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Balance filter">
                <SelectValue placeholder="All balances" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All balances</SelectItem>
                <SelectItem value="outstanding">With outstanding balance</SelectItem>
                <SelectItem value="clear">Balance cleared</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="w-48">
            <Select
              value={lastVisitFilter}
              onValueChange={(val) => {
                setLastVisitFilter(val as "any" | "30d" | "6m");
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Last visit filter">
                <SelectValue placeholder="Last visit: Any time" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Last visit: Any time</SelectItem>
                <SelectItem value="30d">Last 30 days</SelectItem>
                <SelectItem value="6m">Last 6 months</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {canCreate ? (
          <Button variant="primary" onClick={() => setRegisterOpen(true)} className="shrink-0">
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Register patient</span>
          </Button>
        ) : null}
      </div>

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
          columns={columns}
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
              <Button variant="primary" onClick={() => setRegisterOpen(true)}>
                <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Register patient</span>
              </Button>
            ) : undefined
          }
        />
      )}

      <PatientFormModal
        open={registerOpen}
        onOpenChange={setRegisterOpen}
        onSaved={(created) => {
          queryClient.invalidateQueries({ queryKey: ["patients"] });
          navigate(`/patients/${created.id}`);
        }}
      />
    </div>
  );
}
