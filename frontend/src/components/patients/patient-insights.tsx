import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts";
import {
  patientsApi,
  type PatientAgeGroupKey,
  type PatientGenderFilterKey,
  type PatientInsightsGranularity,
  type PatientInsightsRange,
} from "@/api";
import { useAuth } from "@/context/auth-context";
import {
  buildAgeDistributionTakeaway,
  buildGenderTakeaway,
  buildNewPatientsTakeaway,
  buildRegistrationSourceTakeaway,
  computeGrowthPct,
  loadInsightsPrefs,
  saveInsightsPrefs,
} from "@/lib/patient-insights-utils";
import { cn } from "@/lib/utils";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface PatientInsightsProps {
  onViewRegisteredRange: (from: string, to: string, rangeLabel: string) => void;
  onViewWebsitePatients: () => void;
  onViewAgeGroup: (group: PatientAgeGroupKey) => void;
  onViewGender: (gender: PatientGenderFilterKey) => void;
}

const RANGE_LABELS: Record<PatientInsightsRange, string> = {
  "30d": "Last 30 days",
  "3m": "Last 3 months",
  "12m": "Last 12 months",
  all: "All time",
};

const LINE_CONFIG: ChartConfig = {
  count: { label: "New patients", color: "var(--chart-1)" },
};

const SOURCE_CONFIG: ChartConfig = {
  walk_in: { label: "Walk-in", color: "var(--chart-1)" },
  website: { label: "Website", color: "var(--chart-3)" },
  other: { label: "Other", color: "var(--chart-4)" },
};

const AGE_CONFIG: ChartConfig = {
  count: { label: "Patients", color: "var(--chart-1)" },
};

const GENDER_CONFIG: ChartConfig = {
  female: { label: "Female", color: "var(--chart-1)" },
  male: { label: "Male", color: "var(--chart-2)" },
  not_recorded: { label: "Not recorded", color: "var(--chart-4)" },
};

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = React.useState(false);
  React.useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const listener = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener?.("change", listener);
    return () => mq.removeEventListener?.("change", listener);
  }, []);
  return reduced;
}

function CardError({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <div className="flex h-56 flex-col items-center justify-center gap-sm rounded border border-border bg-surface-subtle/40 px-md text-center">
      <AlertCircle className="h-4 w-4 text-text-muted" strokeWidth={1.75} aria-hidden="true" />
      <p className="font-body text-body-md text-text-secondary">Could not load {title.toLowerCase()}.</p>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex items-center gap-xs font-label text-label-sm text-primary hover:underline"
      >
        <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        <span>Retry</span>
      </button>
    </div>
  );
}

function CardSkeleton({ heightClass = "h-56" }: { heightClass?: string }) {
  return (
    <div className={cn("w-full animate-pulse rounded bg-surface-subtle", heightClass)} aria-hidden="true" />
  );
}

export function PatientInsights({
  onViewRegisteredRange,
  onViewWebsitePatients,
  onViewAgeGroup,
  onViewGender,
}: PatientInsightsProps) {
  const { user } = useAuth();
  const prefersReducedMotion = usePrefersReducedMotion();

  const initialPrefs = React.useMemo(() => loadInsightsPrefs(user?.id), [user?.id]);
  const [range, setRange] = React.useState<PatientInsightsRange>(initialPrefs.range);
  const [collapsed, setCollapsed] = React.useState<boolean>(initialPrefs.collapsed);
  const [granularity, setGranularity] = React.useState<PatientInsightsGranularity>(
    initialPrefs.range === "30d" || initialPrefs.range === "3m" ? "weekly" : "monthly"
  );

  React.useEffect(() => {
    const loaded = loadInsightsPrefs(user?.id);
    setRange(loaded.range);
    setCollapsed(loaded.collapsed);
    setGranularity(loaded.range === "30d" || loaded.range === "3m" ? "weekly" : "monthly");
  }, [user?.id]);

  // Accountant never sees Patient insights
  if (user?.role === "accountant") {
    return null;
  }

  const resolvedGranularity: PatientInsightsGranularity =
    range === "30d" ? "weekly" : range === "3m" ? granularity : "monthly";
  const showGranularityToggle = range === "3m";

  const insightsQuery = useQuery({
    queryKey: ["patients", "insights", user?.role, range, resolvedGranularity],
    queryFn: () => patientsApi.insights({ range, granularity: resolvedGranularity }),
    enabled: !collapsed,
    staleTime: 60_000,
  });

  const handleRangeChange = (next: PatientInsightsRange) => {
    setRange(next);
    setGranularity(next === "30d" || next === "3m" ? "weekly" : "monthly");
    saveInsightsPrefs(user?.id, { range: next, collapsed });
  };

  const handleToggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    saveInsightsPrefs(user?.id, { range, collapsed: next });
  };

  const data = insightsQuery.data?.data;
  const isLoading = insightsQuery.isPending;
  const isError = insightsQuery.isError;
  const retry = () => void insightsQuery.refetch();

  // Compute takeaways
  const newPatientsTakeaway = data
    ? buildNewPatientsTakeaway(
        data.new_patients.series,
        data.new_patients.previous_period_count,
        data.granularity
      )
    : "";

  const sourceTakeaway = data
    ? buildRegistrationSourceTakeaway(data.registration_source, data.granularity)
    : "";

  const ageTakeaway = data
    ? buildAgeDistributionTakeaway(data.age_distribution)
    : { text: "", largestKey: "18-59" };

  const genderTakeaway = data ? buildGenderTakeaway(data.gender) : "";

  // Enrich line series with prior period count for tooltip delta
  const lineData = React.useMemo(() => {
    if (!data) return [];
    return data.new_patients.series.map((pt, idx, arr) => {
      const prev = idx > 0 ? arr[idx - 1].count : data.new_patients.previous_period_count;
      return {
        ...pt,
        growthPct: computeGrowthPct(pt.count, prev),
      };
    });
  }, [data]);

  const genderPieData = React.useMemo(() => {
    if (!data) return [];
    const rows: { key: PatientGenderFilterKey; name: string; value: number; pct: number; color: string }[] = [
      {
        key: "female",
        name: "Female",
        value: data.gender.female,
        pct: data.gender.total > 0 ? Math.round((data.gender.female / data.gender.total) * 100) : 0,
        color: "#1F8A2E",
      },
      {
        key: "male",
        name: "Male",
        value: data.gender.male,
        pct: data.gender.total > 0 ? Math.round((data.gender.male / data.gender.total) * 100) : 0,
        color: "#86C98F",
      },
    ];
    if (data.gender.not_recorded > 0) {
      rows.push({
        key: "not_recorded",
        name: "Not recorded",
        value: data.gender.not_recorded,
        pct: data.gender.total > 0 ? Math.round((data.gender.not_recorded / data.gender.total) * 100) : 0,
        color: "#CBD5E1",
      });
    }
    return rows;
  }, [data]);

  const largestGenderKey: PatientGenderFilterKey = data
    ? data.gender.female >= data.gender.male
      ? "female"
      : "male"
    : "female";

  return (
    <section aria-label="Patient insights" className="flex flex-col gap-md">
      {/* Insights header */}
      <div className="flex flex-wrap items-start justify-between gap-md">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-title text-section-title text-text-primary">Patient insights</h2>
          <p className="font-caption text-caption text-text-secondary">
            The date range applies to the time-based charts only.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-sm">
          {!collapsed ? (
            <div className="w-40">
              <Select
                value={range}
                onValueChange={(v) => handleRangeChange(v as PatientInsightsRange)}
              >
                <SelectTrigger aria-label="Insights date range" className="h-9 bg-surface text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="30d">Last 30 days</SelectItem>
                  <SelectItem value="3m">Last 3 months</SelectItem>
                  <SelectItem value="12m">Last 12 months</SelectItem>
                  <SelectItem value="all">All time</SelectItem>
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <button
            type="button"
            onClick={handleToggleCollapsed}
            aria-expanded={!collapsed}
            className="inline-flex h-9 items-center gap-xs rounded border border-border bg-surface px-md font-label text-label-sm text-text-primary hover:bg-surface-subtle"
          >
            {collapsed ? (
              <>
                <ChevronDown className="h-4 w-4 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
                <span>Show insights</span>
              </>
            ) : (
              <>
                <ChevronUp className="h-4 w-4 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
                <span>Hide insights</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 12-column grid with 16px (gap-md) gap */}
      {!collapsed ? (
        <div className="grid grid-cols-12 gap-md">
          {/* CARD 1: New patients over time (8 cols on >=1280px, full row on tablet/mobile) */}
          <article className="col-span-12 flex flex-col justify-between gap-md rounded border border-border bg-surface p-lg xl:col-span-8">
            <div className="flex flex-wrap items-start justify-between gap-sm">
              <div className="flex flex-col gap-0.5">
                <h3 className="font-title text-card-title text-text-primary">
                  New patients over time
                </h3>
                <p className="font-caption text-caption text-text-secondary">
                  {isLoading ? "Loading registration trend..." : newPatientsTakeaway}
                </p>
              </div>

              {showGranularityToggle ? (
                <div
                  role="group"
                  aria-label="Chart granularity"
                  className="inline-flex overflow-hidden rounded border border-border bg-surface"
                >
                  {(
                    [
                      { id: "monthly", label: "Monthly" },
                      { id: "weekly", label: "Weekly" },
                    ] as const
                  ).map((opt, idx) => {
                    const active = resolvedGranularity === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setGranularity(opt.id)}
                        className={cn(
                          "h-8 px-md font-label text-label-sm transition-colors",
                          idx > 0 && "border-l border-border",
                          active
                            ? "bg-primary text-on-primary"
                            : "bg-surface text-text-secondary hover:bg-surface-subtle hover:text-text-primary"
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            {isLoading ? (
              <CardSkeleton />
            ) : isError || !data ? (
              <CardError title="New patients over time" onRetry={retry} />
            ) : (
              <>
                <div role="img" aria-label={`New patients over time: ${newPatientsTakeaway}`}>
                  <ChartContainer config={LINE_CONFIG} className="h-56">
                    <AreaChart data={lineData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="#E2E8F0" />
                      <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 12, fill: "#475569" }}
                        dy={6}
                      />
                      <YAxis
                        allowDecimals={false}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 12, fill: "#475569" }}
                      />
                      <ChartTooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const item = payload[0].payload as {
                            label: string;
                            count: number;
                            growthPct: number | null;
                          };
                          const delta =
                            item.growthPct !== null
                              ? ` (${item.growthPct >= 0 ? "+" : ""}${item.growthPct}%)`
                              : "";
                          return (
                            <div className="rounded bg-[#0F172A] px-sm py-xs font-label text-label-sm tabular-nums text-white">
                              {item.label}: {item.count}
                              {delta}
                            </div>
                          );
                        }}
                      />
                      <Area
                        type="linear"
                        dataKey="count"
                        stroke="#1F8A2E"
                        strokeWidth={2}
                        fill="#1F8A2E"
                        fillOpacity={0.12}
                        dot={{ r: 3.5, fill: "#1F8A2E", strokeWidth: 0 }}
                        activeDot={{ r: 5, fill: "#166520", strokeWidth: 0 }}
                        isAnimationActive={!prefersReducedMotion}
                      />
                    </AreaChart>
                  </ChartContainer>
                </div>

                {/* Accessible visually hidden data table */}
                <table className="sr-only">
                  <caption>New patients over time</caption>
                  <thead>
                    <tr>
                      <th>Period</th>
                      <th>New patients</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lineData.map((pt) => (
                      <tr key={pt.period_start}>
                        <td>{pt.label}</td>
                        <td>{pt.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="flex justify-end border-t border-border pt-sm">
                  <button
                    type="button"
                    onClick={() =>
                      onViewRegisteredRange(data.range_start, data.range_end, RANGE_LABELS[range])
                    }
                    className="font-label text-label-sm text-primary hover:underline"
                  >
                    View list &rarr;
                  </button>
                </div>
              </>
            )}
          </article>

          {/* CARD 2: Registration source (4 cols on >=1280px, full row on tablet/mobile) */}
          <article className="col-span-12 flex flex-col justify-between gap-md rounded border border-border bg-surface p-lg xl:col-span-4">
            <div className="flex flex-col gap-0.5">
              <h3 className="font-title text-card-title text-text-primary">Registration source</h3>
              <p className="font-caption text-caption text-text-secondary">
                {isLoading ? "Loading registration sources..." : sourceTakeaway}
              </p>
            </div>

            {isLoading ? (
              <CardSkeleton />
            ) : isError || !data ? (
              <CardError title="Registration source" onRetry={retry} />
            ) : (
              <>
                {data.registration_source.totals.website === 0 ? (
                  <div className="flex flex-col gap-xs rounded border border-border bg-surface-subtle/50 px-md py-sm">
                    <p className="font-label text-label-sm text-text-primary">
                      No website registrations yet
                    </p>
                    <p className="font-caption text-caption text-text-secondary">
                      Confirmed online booking requests for new patients will appear here automatically.
                    </p>
                  </div>
                ) : null}

                <div role="img" aria-label={`Registration source: ${sourceTakeaway}`}>
                  <ChartContainer config={SOURCE_CONFIG} className="h-40">
                    <BarChart
                      data={data.registration_source.series}
                      margin={{ top: 8, right: 4, left: -20, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} stroke="#E2E8F0" />
                      <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 12, fill: "#475569" }}
                      />
                      <YAxis
                        allowDecimals={false}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 12, fill: "#475569" }}
                      />
                      <ChartTooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const row = payload[0].payload as {
                            label: string;
                            walk_in: number;
                            website: number;
                            other: number;
                          };
                          return (
                            <div className="rounded bg-[#0F172A] px-sm py-xs font-caption text-caption tabular-nums text-white">
                              <p className="font-label">{row.label}</p>
                              <p>Walk-in: {row.walk_in}</p>
                              <p>Website: {row.website}</p>
                              <p>Other: {row.other}</p>
                            </div>
                          );
                        }}
                      />
                      <Bar
                        dataKey="walk_in"
                        stackId="source"
                        fill="#1F8A2E"
                        maxBarSize={22}
                        isAnimationActive={!prefersReducedMotion}
                      />
                      <Bar
                        dataKey="website"
                        stackId="source"
                        fill="#3F4A5C"
                        maxBarSize={22}
                        isAnimationActive={!prefersReducedMotion}
                      />
                      <Bar
                        dataKey="other"
                        stackId="source"
                        fill="#CBD5E1"
                        maxBarSize={22}
                        isAnimationActive={!prefersReducedMotion}
                      />
                    </BarChart>
                  </ChartContainer>
                </div>

                {/* Legend with counts and percentages for the selected range */}
                <ul className="flex flex-col gap-xs font-caption text-caption">
                  <li className="flex items-center justify-between gap-sm">
                    <span className="inline-flex items-center gap-xs text-text-secondary">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#1F8A2E]" aria-hidden="true" />
                      <span>Walk-in</span>
                    </span>
                    <span className="font-body text-body-medium tabular-nums text-text-primary">
                      {data.registration_source.totals.walk_in} ({data.registration_source.percentages.walk_in}%)
                    </span>
                  </li>
                  <li className="flex items-center justify-between gap-sm">
                    <span className="inline-flex items-center gap-xs text-text-secondary">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#3F4A5C]" aria-hidden="true" />
                      <span>Website</span>
                    </span>
                    <span className="font-body text-body-medium tabular-nums text-text-primary">
                      {data.registration_source.totals.website} ({data.registration_source.percentages.website}%)
                    </span>
                  </li>
                  <li className="flex items-center justify-between gap-sm">
                    <span className="inline-flex items-center gap-xs text-text-secondary">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#CBD5E1]" aria-hidden="true" />
                      <span>Other</span>
                    </span>
                    <span className="font-body text-body-medium tabular-nums text-text-primary">
                      {data.registration_source.totals.other} ({data.registration_source.percentages.other}%)
                    </span>
                  </li>
                </ul>

                <table className="sr-only">
                  <caption>Registration source</caption>
                  <thead>
                    <tr>
                      <th>Period</th>
                      <th>Walk-in</th>
                      <th>Website</th>
                      <th>Other</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.registration_source.series.map((s) => (
                      <tr key={s.period_start}>
                        <td>{s.label}</td>
                        <td>{s.walk_in}</td>
                        <td>{s.website}</td>
                        <td>{s.other}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="flex justify-end border-t border-border pt-sm">
                  <button
                    type="button"
                    onClick={onViewWebsitePatients}
                    className="font-label text-label-sm text-primary hover:underline"
                  >
                    View website patients &rarr;
                  </button>
                </div>
              </>
            )}
          </article>

          {/* CARD 3: Age distribution (6 cols on >=768px) */}
          <article className="col-span-12 flex flex-col justify-between gap-md rounded border border-border bg-surface p-lg md:col-span-6">
            <div className="flex flex-col gap-0.5">
              <h3 className="font-title text-card-title text-text-primary">Age distribution</h3>
              <p className="font-caption text-caption text-text-secondary">
                {isLoading ? "Loading age distribution..." : ageTakeaway.text}
              </p>
            </div>

            {isLoading ? (
              <CardSkeleton heightClass="h-48" />
            ) : isError || !data ? (
              <CardError title="Age distribution" onRetry={retry} />
            ) : (
              <>
                <div role="img" aria-label={`Age distribution: ${ageTakeaway.text}`}>
                  <ChartContainer config={AGE_CONFIG} className="h-48">
                    <BarChart
                      data={data.age_distribution}
                      margin={{ top: 20, right: 8, left: 8, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} stroke="#E2E8F0" />
                      <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 12, fill: "#475569" }}
                      />
                      <YAxis hide />
                      <ChartTooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const item = payload[0].payload as { label: string; count: number };
                          return (
                            <div className="rounded bg-[#0F172A] px-sm py-xs font-label text-label-sm tabular-nums text-white">
                              {item.label}: {item.count}
                            </div>
                          );
                        }}
                      />
                      <Bar
                        dataKey="count"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={44}
                        isAnimationActive={!prefersReducedMotion}
                        className="cursor-pointer"
                        onClick={(barData) => {
                          const key = (barData as unknown as { key?: PatientAgeGroupKey })?.key;
                          if (key) onViewAgeGroup(key);
                        }}
                      >
                        {data.age_distribution.map((entry) => {
                          const fill =
                            entry.key === "not_recorded"
                              ? "#CBD5E1"
                              : entry.key === ageTakeaway.largestKey
                                ? "#1F8A2E"
                                : "#86C98F";
                          return <Cell key={entry.key} fill={fill} />;
                        })}
                        <LabelList
                          dataKey="count"
                          position="top"
                          fill="#0F172A"
                          fontSize={12}
                          fontWeight={600}
                        />
                      </Bar>
                    </BarChart>
                  </ChartContainer>
                </div>

                <table className="sr-only">
                  <caption>Age distribution</caption>
                  <thead>
                    <tr>
                      <th>Age group</th>
                      <th>Patients</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.age_distribution.map((g) => (
                      <tr key={g.key}>
                        <td>{g.label}</td>
                        <td>{g.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="flex justify-end border-t border-border pt-sm">
                  <button
                    type="button"
                    onClick={() => onViewAgeGroup(ageTakeaway.largestKey as PatientAgeGroupKey)}
                    className="font-label text-label-sm text-primary hover:underline"
                  >
                    View list &rarr;
                  </button>
                </div>
              </>
            )}
          </article>

          {/* CARD 4: Gender (6 cols on >=768px) */}
          <article className="col-span-12 flex flex-col justify-between gap-md rounded border border-border bg-surface p-lg md:col-span-6">
            <div className="flex flex-col gap-0.5">
              <h3 className="font-title text-card-title text-text-primary">Gender</h3>
              <p className="font-caption text-caption text-text-secondary">
                {isLoading ? "Loading gender breakdown..." : genderTakeaway}
              </p>
            </div>

            {isLoading ? (
              <CardSkeleton heightClass="h-48" />
            ) : isError || !data ? (
              <CardError title="Gender" onRetry={retry} />
            ) : (
              <>
                <div
                  role="img"
                  aria-label={`Gender: ${genderTakeaway}`}
                  className="flex flex-col items-center justify-center gap-lg sm:flex-row"
                >
                  <div className="relative h-44 w-44 shrink-0">
                    <ChartContainer config={GENDER_CONFIG} className="h-44 w-44">
                      <PieChart>
                        <ChartTooltip
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const item = payload[0].payload as { name: string; value: number; pct: number };
                            return (
                              <div className="rounded bg-[#0F172A] px-sm py-xs font-label text-label-sm tabular-nums text-white">
                                {item.name}: {item.value} ({item.pct}%)
                              </div>
                            );
                          }}
                        />
                        <Pie
                          data={genderPieData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius="58%"
                          outerRadius="86%"
                          startAngle={90}
                          endAngle={-270}
                          strokeWidth={0}
                          isAnimationActive={!prefersReducedMotion}
                        >
                          {genderPieData.map((entry) => (
                            <Cell key={entry.key} fill={entry.color} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ChartContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="font-display text-kpi-number tabular-nums text-text-primary">
                        {data.gender.total}
                      </span>
                      <span className="font-caption text-caption text-text-secondary">Total</span>
                    </div>
                  </div>

                  <ul className="flex min-w-[160px] flex-col gap-sm font-body text-body-md">
                    {genderPieData.map((item) => (
                      <li key={item.key} className="flex items-center justify-between gap-lg">
                        <span className="inline-flex items-center gap-xs text-text-secondary">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: item.color }}
                            aria-hidden="true"
                          />
                          <span>{item.name}</span>
                        </span>
                        <span className="font-body text-body-medium tabular-nums text-text-primary">
                          {item.value} ({item.pct}%)
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <table className="sr-only">
                  <caption>Gender</caption>
                  <thead>
                    <tr>
                      <th>Gender</th>
                      <th>Patients</th>
                    </tr>
                  </thead>
                  <tbody>
                    {genderPieData.map((g) => (
                      <tr key={g.key}>
                        <td>{g.name}</td>
                        <td>{g.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="flex justify-end border-t border-border pt-sm">
                  <button
                    type="button"
                    onClick={() => onViewGender(largestGenderKey)}
                    className="font-label text-label-sm text-primary hover:underline"
                  >
                    View list &rarr;
                  </button>
                </div>
              </>
            )}
          </article>
        </div>
      ) : null}
    </section>
  );
}
