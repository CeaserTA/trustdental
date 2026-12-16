import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import * as Popover from "@radix-ui/react-popover";
import { AlertCircle, Plus, SlidersHorizontal, X } from "lucide-react";
import {
  patientsApi,
  type Patient,
  type PatientAgeGroupKey,
  type PatientGenderFilterKey,
  type RegistrationSource,
} from "@/api";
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
import { PatientInsights } from "@/components/patients/patient-insights";
import { DataQualityBar } from "@/components/patients/data-quality-bar";

const AGE_GROUP_LABELS: Record<PatientAgeGroupKey, string> = {
  "0-12": "0–12",
  "13-17": "13–17",
  "18-59": "18–59",
  "60+": "60+",
  not_recorded: "Not recorded",
};

const GENDER_LABELS: Record<PatientGenderFilterKey, string> = {
  female: "Female",
  male: "Male",
  not_recorded: "Not recorded",
};

const SOURCE_LABELS: Record<RegistrationSource, string> = {
  walk_in: "Walk-in",
  website: "Website",
  other: "Other",
};

export function PatientsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const tableRef = React.useRef<HTMLDivElement>(null);

  const [search, setSearch] = React.useState("");
  const [selectedBalance, setSelectedBalance] = React.useState<"all" | "gt0" | "clear">("all");
  const [lastVisitFilter, setLastVisitFilter] = React.useState<"any" | "30d" | "6m">("any");
  const [recallFilter, setRecallFilter] = React.useState<"all" | "due">("all");
  const [upcomingFilter, setUpcomingFilter] = React.useState<"all" | "none">("all");
  const [insuranceFilter, setInsuranceFilter] = React.useState<"all" | "insured" | "self_pay">("all");
  const [registeredFilter, setRegisteredFilter] = React.useState<"all" | "this_month">("all");
  const [registeredRange, setRegisteredRange] = React.useState<{
    from: string;
    to: string;
    label: string;
  } | null>(null);
  const [sourceFilter, setSourceFilter] = React.useState<"all" | RegistrationSource>("all");
  const [ageGroupFilter, setAgeGroupFilter] = React.useState<"all" | PatientAgeGroupKey>("all");
  const [genderFilter, setGenderFilter] = React.useState<"all" | PatientGenderFilterKey>("all");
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
        registeredRange,
        sourceFilter,
        ageGroupFilter,
        genderFilter,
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
        registered_from: registeredRange?.from,
        registered_to: registeredRange?.to,
        registration_source: isAccountant || sourceFilter === "all" ? undefined : sourceFilter,
        age_group: isAccountant || ageGroupFilter === "all" ? undefined : ageGroupFilter,
        gender: isAccountant || genderFilter === "all" ? undefined : genderFilter,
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
    setRegisteredRange(null);
    setSourceFilter("all");
    setAgeGroupFilter("all");
    setGenderFilter("all");
  };

  const handleClearFilters = () => {
    setSearch("");
    resetSegmentFilters();
    setPage(1);
  };

  const scrollToTable = () => {
    tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const noInsightsFilters =
    registeredRange === null &&
    sourceFilter === "all" &&
    ageGroupFilter === "all" &&
    genderFilter === "all";

  const activeTile: SummaryTileKey | null = React.useMemo(() => {
    if (!noInsightsFilters) return null;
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
  }, [noInsightsFilters, registeredFilter, selectedBalance, recallFilter, upcomingFilter, insuranceFilter]);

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
    const chips: { key: string; label: string; onRemove: () => void }[] = [];
    if (registeredFilter === "this_month") {
      chips.push({
        key: "registered_this_month",
        label: "Registered: This month",
        onRemove: () => {
          setRegisteredFilter("all");
          setPage(1);
        },
      });
    }
    if (registeredRange) {
      chips.push({
        key: "registered_range",
        label: `Registered: ${registeredRange.label}`,
        onRemove: () => {
          setRegisteredRange(null);
          setPage(1);
        },
      });
    }
    if (balanceFilter === "gt0") {
      chips.push({
        key: "balance_gt0",
        label: "Balance: Outstanding",
        onRemove: () => {
          setSelectedBalance("all");
          setPage(1);
        },
      });
    }
    if (balanceFilter === "clear") {
      chips.push({
        key: "balance_clear",
        label: "Balance: Cleared",
        onRemove: () => {
          setSelectedBalance("all");
          setPage(1);
        },
      });
    }
    if (!isAccountant && recallFilter === "due") {
      chips.push({
        key: "recall_due",
        label: "Due for recall",
        onRemove: () => {
          setRecallFilter("all");
          setPage(1);
        },
      });
    }
    if (!isAccountant && upcomingFilter === "none") {
      chips.push({
        key: "upcoming_none",
        label: "Upcoming: None",
        onRemove: () => {
          setUpcomingFilter("all");
          setPage(1);
        },
      });
    }
    if (!isDentist && insuranceFilter === "insured") {
      chips.push({
        key: "insurance_insured",
        label: "Insurance: Insured",
        onRemove: () => {
          setInsuranceFilter("all");
          setPage(1);
        },
      });
    }
    if (!isDentist && insuranceFilter === "self_pay") {
      chips.push({
        key: "insurance_self_pay",
        label: "Insurance: Self-pay",
        onRemove: () => {
          setInsuranceFilter("all");
          setPage(1);
        },
      });
    }
    if (!isAccountant && lastVisitFilter === "30d") {
      chips.push({
        key: "last_visit_30d",
        label: "Last visit: 30 days",
        onRemove: () => {
          setLastVisitFilter("any");
          setPage(1);
        },
      });
    }
    if (!isAccountant && lastVisitFilter === "6m") {
      chips.push({
        key: "last_visit_6m",
        label: "Last visit: 6 months",
        onRemove: () => {
          setLastVisitFilter("any");
          setPage(1);
        },
      });
    }
    if (!isAccountant && sourceFilter !== "all") {
      chips.push({
        key: "source",
        label: `Source: ${SOURCE_LABELS[sourceFilter]}`,
        onRemove: () => {
          setSourceFilter("all");
          setPage(1);
        },
      });
    }
    if (!isAccountant && ageGroupFilter !== "all") {
      chips.push({
        key: "age_group",
        label: `Age: ${AGE_GROUP_LABELS[ageGroupFilter]}`,
        onRemove: () => {
          setAgeGroupFilter("all");
          setPage(1);
        },
      });
    }
    if (!isAccountant && genderFilter !== "all") {
      chips.push({
        key: "gender",
        label: `Gender: ${GENDER_LABELS[genderFilter]}`,
        onRemove: () => {
          setGenderFilter("all");
          setPage(1);
        },
      });
    }
    return chips;
  }, [
    registeredFilter,
    registeredRange,
    balanceFilter,
    isAccountant,
    isDentist,
    recallFilter,
    upcomingFilter,
    insuranceFilter,
    lastVisitFilter,
    sourceFilter,
    ageGroupFilter,
    genderFilter,
  ]);

  const moreFiltersCount = [
    !isDentist && insuranceFilter !== "all",
    registeredFilter !== "all" || registeredRange !== null,
    !isAccountant && sourceFilter !== "all",
    !isAccountant && ageGroupFilter !== "all",
    !isAccountant && genderFilter !== "all",
  ].filter(Boolean).length;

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
      {/* Five summary tiles (strictly untouched) */}
      <PatientSummary activeTile={activeTile} onSelectTile={handleSelectTile} />

      {/* Patient insights (four charts; hidden for Accountant) */}
      <PatientInsights
        onViewRegisteredRange={(from, to, label) => {
          resetSegmentFilters();
          setRegisteredRange({ from, to, label });
          setPage(1);
          scrollToTable();
        }}
        onViewWebsitePatients={() => {
          resetSegmentFilters();
          setSourceFilter("website");
          setPage(1);
          scrollToTable();
        }}
        onViewAgeGroup={(group) => {
          resetSegmentFilters();
          setAgeGroupFilter(group);
          setPage(1);
          scrollToTable();
        }}
        onViewGender={(gender) => {
          resetSegmentFilters();
          setGenderFilter(gender);
          setPage(1);
          scrollToTable();
        }}
      />

      {/* Slim collapsible Data quality bar (Admin-only, collapsed by default) */}
      <DataQualityBar />

      {/* Compact single-line Filters row (scrolls horizontally on tablet) */}
      <div
        ref={tableRef}
        className="flex flex-col justify-between gap-sm xl:flex-row xl:items-center"
      >
        <div className="flex flex-1 items-center gap-sm overflow-x-auto pb-0.5">
          <SearchInput
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            label="Filter patients"
            placeholder="Name, phone (+256...) or TD-000123"
            className="w-64 shrink-0"
          />

          {canViewBilling ? (
            <div className="w-44 shrink-0">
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
              <div className="w-40 shrink-0">
                <Select
                  value={lastVisitFilter}
                  onValueChange={(val) => {
                    setLastVisitFilter(val as "any" | "30d" | "6m");
                    setPage(1);
                  }}
                >
                  <SelectTrigger aria-label="Last visit filter">
                    <SelectValue placeholder="Last visit" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">Last visit</SelectItem>
                    <SelectItem value="30d">Last 30 days</SelectItem>
                    <SelectItem value="6m">Last 6 months</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="w-40 shrink-0">
                <Select
                  value={upcomingFilter}
                  onValueChange={(val) => {
                    setUpcomingFilter(val as "all" | "none");
                    setPage(1);
                  }}
                >
                  <SelectTrigger aria-label="Upcoming appointment filter">
                    <SelectValue placeholder="Upcoming" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Upcoming</SelectItem>
                    <SelectItem value="none">No upcoming appt</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </>
          ) : null}

          {/* More filters popover */}
          <Popover.Root>
            <Popover.Trigger asChild>
              <Button variant="secondary" className="shrink-0">
                <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>More filters{moreFiltersCount > 0 ? ` (${moreFiltersCount})` : ""}</span>
              </Button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="start"
                sideOffset={6}
                className="z-50 flex w-72 flex-col gap-md rounded border border-border bg-surface p-md shadow-sm"
              >
                <p className="font-label text-label-sm text-text-primary">More filters</p>

                {!isDentist ? (
                  <div className="flex flex-col gap-xs">
                    <label className="font-caption text-caption text-text-secondary">
                      Insurance
                    </label>
                    <Select
                      value={insuranceFilter}
                      onValueChange={(val) => {
                        setInsuranceFilter(val as "all" | "insured" | "self_pay");
                        setPage(1);
                      }}
                    >
                      <SelectTrigger aria-label="Insurance filter">
                        <SelectValue placeholder="All" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All</SelectItem>
                        <SelectItem value="insured">Insured</SelectItem>
                        <SelectItem value="self_pay">Self-pay</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}

                <div className="flex flex-col gap-xs">
                  <label className="font-caption text-caption text-text-secondary">
                    Registered
                  </label>
                  <Select
                    value={registeredFilter}
                    onValueChange={(val) => {
                      setRegisteredRange(null);
                      setRegisteredFilter(val as "all" | "this_month");
                      setPage(1);
                    }}
                  >
                    <SelectTrigger aria-label="Registered filter">
                      <SelectValue placeholder="All time" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All time</SelectItem>
                      <SelectItem value="this_month">This month</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {!isAccountant ? (
                  <>
                    <div className="flex flex-col gap-xs">
                      <label className="font-caption text-caption text-text-secondary">
                        Registration source
                      </label>
                      <Select
                        value={sourceFilter}
                        onValueChange={(val) => {
                          setSourceFilter(val as "all" | RegistrationSource);
                          setPage(1);
                        }}
                      >
                        <SelectTrigger aria-label="Registration source filter">
                          <SelectValue placeholder="All sources" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All sources</SelectItem>
                          <SelectItem value="walk_in">Walk-in</SelectItem>
                          <SelectItem value="website">Website</SelectItem>
                          <SelectItem value="other">Other</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex flex-col gap-xs">
                      <label className="font-caption text-caption text-text-secondary">
                        Age group
                      </label>
                      <Select
                        value={ageGroupFilter}
                        onValueChange={(val) => {
                          setAgeGroupFilter(val as "all" | PatientAgeGroupKey);
                          setPage(1);
                        }}
                      >
                        <SelectTrigger aria-label="Age group filter">
                          <SelectValue placeholder="All ages" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All ages</SelectItem>
                          <SelectItem value="0-12">0–12</SelectItem>
                          <SelectItem value="13-17">13–17</SelectItem>
                          <SelectItem value="18-59">18–59</SelectItem>
                          <SelectItem value="60+">60+</SelectItem>
                          <SelectItem value="not_recorded">Not recorded</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex flex-col gap-xs">
                      <label className="font-caption text-caption text-text-secondary">
                        Gender
                      </label>
                      <Select
                        value={genderFilter}
                        onValueChange={(val) => {
                          setGenderFilter(val as "all" | PatientGenderFilterKey);
                          setPage(1);
                        }}
                      >
                        <SelectTrigger aria-label="Gender filter">
                          <SelectValue placeholder="All genders" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All genders</SelectItem>
                          <SelectItem value="female">Female</SelectItem>
                          <SelectItem value="male">Male</SelectItem>
                          <SelectItem value="not_recorded">Not recorded</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </>
                ) : null}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </div>

        {canCreate ? (
          <Button variant="primary" onClick={() => navigate("/patients/new")} className="shrink-0">
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Register patient</span>
          </Button>
        ) : null}
      </div>

      {/* Active filter removable chips + Clear all */}
      {activeFilterChips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-xs">
          {activeFilterChips.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex items-center gap-xs rounded border border-primary-tint-border bg-primary-tint px-sm py-0.5 font-caption text-caption text-primary-tint-text"
            >
              <span>{chip.label}</span>
              <button
                type="button"
                aria-label={`Remove ${chip.label} filter`}
                onClick={chip.onRemove}
                className="rounded-sm p-0.5 hover:bg-primary/10"
              >
                <X className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={handleClearFilters}
            className="ml-xs font-caption text-caption text-text-secondary hover:text-text-primary hover:underline"
          >
            Clear all
          </button>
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
