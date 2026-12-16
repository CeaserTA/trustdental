import * as React from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Info, RefreshCw } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts";
import {
  dashboardAnalyticsApi,
  type DashboardAnalyticsRange,
} from "@/api";
import { useAuth } from "@/context/auth-context";
import {
  buildInsuranceMixTakeaway,
  buildNetIncomeTakeaway,
  buildNoShowTakeaway,
  formatCompactUgx,
  loadAnalyticsRange,
  saveAnalyticsRange,
} from "@/lib/dashboard-analytics-utils";
import { formatUGX } from "@/lib/formatters";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const REV_EXP_CONFIG: ChartConfig = {
  revenue: { label: "Revenue", color: "var(--chart-1)" },
  expenses: { label: "Expenses", color: "var(--chart-slate)" },
};

const OUTCOMES_CONFIG: ChartConfig = {
  completed: { label: "Completed", color: "var(--chart-1)" },
  cancelled: { label: "Cancelled", color: "var(--chart-amber)" },
  no_show: { label: "No-show", color: "var(--chart-slate)" },
};

const INSURANCE_CONFIG: ChartConfig = {
  insurers: { label: "Insurance mix", color: "var(--chart-1)" },
};

const INSURANCE_PALETTE = [
  "#1F8A2E", // top 1
  "#86C98F", // top 2
  "#3F4A5C", // top 3
  "#D97706", // top 4
  "#64748B", // Other
  "#CBD5E1", // Self-pay
] as const;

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

function TitleWithInfo({ title, info }: { title: string; info: string }) {
  return (
    <div className="inline-flex items-center gap-xs">
      <h3 className="font-title text-card-title text-text-primary">{title}</h3>
      <span
        title={info}
        aria-label={info}
        className="inline-flex cursor-help items-center text-text-muted hover:text-text-secondary"
      >
        <Info className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      </span>
    </div>
  );
}

function CardSkeleton({ heightClass = "h-52" }: { heightClass?: string }) {
  return <div className={`w-full animate-pulse rounded bg-surface-subtle ${heightClass}`} aria-hidden="true" />;
}

function CardError({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <div className="flex h-52 flex-col items-center justify-center gap-sm rounded border border-border bg-surface-subtle/40 px-md text-center">
      <AlertCircle className="h-4 w-4 text-text-muted" strokeWidth={1.75} aria-hidden="true" />
      <p className="font-body text-body-md text-text-secondary">
        Could not load {title.toLowerCase()}.
      </p>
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

function CardEmpty({ message = "No data for this period" }: { message?: string }) {
  return (
    <div className="flex h-52 items-center justify-center rounded border border-border bg-surface-subtle/30 px-md text-center">
      <p className="font-body text-body-md text-text-muted">{message}</p>
    </div>
  );
}

export function AdminDashboardAnalytics() {
  const { user } = useAuth();
  const prefersReducedMotion = usePrefersReducedMotion();

  const [range, setRange] = React.useState<DashboardAnalyticsRange>(() =>
    loadAnalyticsRange(user?.id)
  );

  React.useEffect(() => {
    setRange(loadAnalyticsRange(user?.id));
  }, [user?.id]);

  // Admin only
  if (user?.role !== "admin") {
    return null;
  }

  const analyticsQuery = useQuery({
    queryKey: ["dashboard", "analytics", range],
    queryFn: () => dashboardAnalyticsApi.get(range),
    staleTime: 60_000,
  });

  const handleRangeChange = (next: DashboardAnalyticsRange) => {
    setRange(next);
    saveAnalyticsRange(user?.id, next);
  };

  const data = analyticsQuery.data?.data;
  const isLoading = analyticsQuery.isPending;
  const isError = analyticsQuery.isError;
  const retry = () => void analyticsQuery.refetch();

  const netTakeaway = data
    ? buildNetIncomeTakeaway(data.revenue_expenses.current_month_net)
    : null;
  const hasRevExpData = Boolean(
    data && data.revenue_expenses.series.some((m) => m.revenue > 0 || m.expenses > 0)
  );

  const noShowTakeaway = data
    ? buildNoShowTakeaway(data.appointment_outcomes.no_show_rate, data.appointment_outcomes.totals.total)
    : "";
  const hasOutcomesData = Boolean(data && data.appointment_outcomes.totals.total > 0);

  const serviceItems = data?.revenue_by_service.items ?? [];
  const maxServiceAmount = Math.max(1, ...serviceItems.map((s) => s.amount));

  const insuranceMix = data?.insurance_mix;
  const insuranceTakeaway = insuranceMix
    ? buildInsuranceMixTakeaway(insuranceMix.insured_pct, insuranceMix.total_patients)
    : "";

  const insuranceChartRows = React.useMemo(() => {
    if (!insuranceMix) return [];
    return insuranceMix.insurers.map((item, idx) => {
      let color: string;
      if (item.label === "Self-pay") {
        color = "#CBD5E1";
      } else if (item.label === "Other") {
        color = "#64748B";
      } else {
        color = INSURANCE_PALETTE[Math.min(idx, 3)];
      }
      return {
        name: item.label,
        value: item.count,
        color,
      };
    });
  }, [insuranceMix]);

  return (
    <section aria-label="Analytics" className="mt-md flex flex-col gap-md">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-md">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-title text-section-title text-text-primary">Analytics</h2>
          <p className="font-caption text-caption text-text-secondary">
            The date range applies to charts marked &apos;Selected range&apos;.
          </p>
        </div>

        <div className="w-40">
          <Select
            value={range}
            onValueChange={(v) => handleRangeChange(v as DashboardAnalyticsRange)}
          >
            <SelectTrigger aria-label="Analytics date range" className="h-9 bg-surface text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="this_month">This month</SelectItem>
              <SelectItem value="last_month">Last month</SelectItem>
              <SelectItem value="3m">Last 3 months</SelectItem>
              <SelectItem value="12m">Last 12 months</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Card (a): Revenue vs expenses — full width */}
      <article className="flex flex-col gap-md rounded border border-border bg-surface p-lg">
        <div className="flex flex-wrap items-start justify-between gap-sm">
          <div className="flex flex-col gap-0.5">
            <TitleWithInfo
              title="Revenue vs expenses"
              info="Revenue is cash received from non-reversed payments by paid date (including insurance payments). Expenses are summed by expense date. Net income = revenue minus expenses."
            />
            <span className="font-caption text-caption text-text-muted">Last 6 months</span>
            <p className="mt-xs font-caption text-caption text-text-secondary">
              {isLoading ? (
                "Loading monthly cash flow..."
              ) : netTakeaway ? (
                <>
                  {netTakeaway.prefix}
                  <span className={netTakeaway.isNegative ? "font-label text-[#DC2626]" : "font-label text-text-primary"}>
                    {netTakeaway.amountLabel}
                  </span>
                  {netTakeaway.suffix}
                </>
              ) : null}
            </p>
          </div>

          <div className="flex items-center gap-md font-caption text-caption text-text-secondary">
            <span className="inline-flex items-center gap-xs">
              <span className="h-2.5 w-2.5 rounded-full bg-[#1F8A2E]" aria-hidden="true" />
              <span>Revenue</span>
            </span>
            <span className="inline-flex items-center gap-xs">
              <span className="h-2.5 w-2.5 rounded-full bg-[#64748B]" aria-hidden="true" />
              <span>Expenses</span>
            </span>
          </div>
        </div>

        {isLoading ? (
          <CardSkeleton />
        ) : isError || !data ? (
          <CardError title="Revenue vs expenses" onRetry={retry} />
        ) : !hasRevExpData ? (
          <CardEmpty />
        ) : (
          <>
            <div
              role="img"
              aria-label={`Revenue vs expenses over the last 6 months. ${netTakeaway ? `${netTakeaway.prefix}${netTakeaway.amountLabel}${netTakeaway.suffix}` : ""}`}
            >
              <ChartContainer config={REV_EXP_CONFIG} className="h-52">
                <BarChart
                  data={data.revenue_expenses.series}
                  margin={{ top: 8, right: 8, left: -8, bottom: 0 }}
                  barGap={4}
                >
                  <CartesianGrid vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 12, fill: "#475569" }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 12, fill: "#475569" }}
                    tickFormatter={(v) => formatCompactUgx(Number(v))}
                  />
                  <ChartTooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0].payload as {
                        label: string;
                        revenue: number;
                        expenses: number;
                      };
                      const net = row.revenue - row.expenses;
                      return (
                        <div className="rounded bg-[#0F172A] px-sm py-xs font-caption text-caption tabular-nums text-white">
                          <p className="font-label">{row.label}</p>
                          <p>Revenue: {formatUGX(row.revenue)}</p>
                          <p>Expenses: {formatUGX(row.expenses)}</p>
                          <p className={net < 0 ? "text-[#FCA5A5]" : "text-[#86C98F]"}>
                            Net: {formatUGX(net)}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="revenue"
                    fill="#1F8A2E"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={!prefersReducedMotion}
                  />
                  <Bar
                    dataKey="expenses"
                    fill="#64748B"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={!prefersReducedMotion}
                  />
                </BarChart>
              </ChartContainer>
            </div>

            <table className="sr-only">
              <caption>Revenue vs expenses (Last 6 months)</caption>
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Revenue (UGX)</th>
                  <th>Expenses (UGX)</th>
                </tr>
              </thead>
              <tbody>
                {data.revenue_expenses.series.map((m) => (
                  <tr key={m.period_start}>
                    <td>{m.label}</td>
                    <td>{m.revenue}</td>
                    <td>{m.expenses}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        <div className="flex justify-end border-t border-border pt-sm">
          <Link to="/reports" className="font-label text-label-sm text-primary hover:underline">
            View report &rarr;
          </Link>
        </div>
      </article>

      {/* Card (b): Appointments by outcome — full width */}
      <article className="flex flex-col gap-md rounded border border-border bg-surface p-lg">
        <div className="flex flex-wrap items-start justify-between gap-sm">
          <div className="flex flex-col gap-0.5">
            <TitleWithInfo
              title="Appointments by outcome"
              info="Counts completed, cancelled, and no-show appointments by start date in the selected range. Scheduled, confirmed, checked-in, and in-progress appointments are excluded. No-show rate = no-show / (completed + cancelled + no-show)."
            />
            <span className="font-caption text-caption text-text-muted">Selected range</span>
            <p className="mt-xs font-caption text-caption text-text-secondary">
              {isLoading ? "Loading appointment outcomes..." : noShowTakeaway}
            </p>
          </div>

          <div className="flex items-center gap-md font-caption text-caption text-text-secondary">
            <span className="inline-flex items-center gap-xs">
              <span className="h-2.5 w-2.5 rounded-full bg-[#1F8A2E]" aria-hidden="true" />
              <span>Completed{data ? ` (${data.appointment_outcomes.totals.completed})` : ""}</span>
            </span>
            <span className="inline-flex items-center gap-xs">
              <span className="h-2.5 w-2.5 rounded-full bg-[#D97706]" aria-hidden="true" />
              <span>Cancelled{data ? ` (${data.appointment_outcomes.totals.cancelled})` : ""}</span>
            </span>
            <span className="inline-flex items-center gap-xs">
              <span className="h-2.5 w-2.5 rounded-full bg-[#64748B]" aria-hidden="true" />
              <span>No-show{data ? ` (${data.appointment_outcomes.totals.no_show})` : ""}</span>
            </span>
          </div>
        </div>

        {isLoading ? (
          <CardSkeleton />
        ) : isError || !data ? (
          <CardError title="Appointments by outcome" onRetry={retry} />
        ) : !hasOutcomesData ? (
          <CardEmpty message="No data for this period" />
        ) : (
          <>
            <div role="img" aria-label={`Appointments by outcome. ${noShowTakeaway}`}>
              <ChartContainer config={OUTCOMES_CONFIG} className="h-52">
                <BarChart
                  data={data.appointment_outcomes.series}
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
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
                        period_start: string;
                        completed: number;
                        cancelled: number;
                        no_show: number;
                      };
                      return (
                        <div className="rounded bg-[#0F172A] px-sm py-xs font-caption text-caption tabular-nums text-white">
                          <p className="font-label">
                            {row.label} ({row.period_start})
                          </p>
                          <p>Completed: {row.completed}</p>
                          <p>Cancelled: {row.cancelled}</p>
                          <p>No-show: {row.no_show}</p>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="completed"
                    stackId="outcome"
                    fill="#1F8A2E"
                    maxBarSize={26}
                    isAnimationActive={!prefersReducedMotion}
                  />
                  <Bar
                    dataKey="cancelled"
                    stackId="outcome"
                    fill="#D97706"
                    maxBarSize={26}
                    isAnimationActive={!prefersReducedMotion}
                  />
                  <Bar
                    dataKey="no_show"
                    stackId="outcome"
                    fill="#64748B"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={26}
                    isAnimationActive={!prefersReducedMotion}
                  />
                </BarChart>
              </ChartContainer>
            </div>

            <table className="sr-only">
              <caption>Appointments by outcome</caption>
              <thead>
                <tr>
                  <th>Period</th>
                  <th>Completed</th>
                  <th>Cancelled</th>
                  <th>No-show</th>
                </tr>
              </thead>
              <tbody>
                {data.appointment_outcomes.series.map((p) => (
                  <tr key={p.period_start}>
                    <td>{p.label}</td>
                    <td>{p.completed}</td>
                    <td>{p.cancelled}</td>
                    <td>{p.no_show}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        <div className="flex justify-end border-t border-border pt-sm">
          <Link
            to="/appointments?view=list"
            className="font-label text-label-sm text-primary hover:underline"
          >
            View report &rarr;
          </Link>
        </div>
      </article>

      {/* Row C: Revenue by service (left half) + Insurance mix (right half), equal height */}
      <div className="grid grid-cols-1 gap-md md:grid-cols-2">
        {/* Card (c): Revenue by service */}
        <article className="flex flex-col justify-between gap-md rounded border border-border bg-surface p-lg">
          <div className="flex flex-col gap-md">
            <div className="flex flex-col gap-0.5">
              <TitleWithInfo
                title="Revenue by service"
                info="Billed amount: invoice item line totals (excluding void and draft invoices) by issue date, reduced proportionally by each invoice's discount."
              />
              <span className="font-caption text-caption text-text-muted">Selected range</span>
              <p className="mt-xs font-caption text-caption text-text-secondary">
                Top 6 services by billed amount.
              </p>
            </div>

            {isLoading ? (
              <CardSkeleton heightClass="h-56" />
            ) : isError || !data ? (
              <CardError title="Revenue by service" onRetry={retry} />
            ) : serviceItems.length === 0 ? (
              <CardEmpty />
            ) : (
              <>
                <ul
                  role="img"
                  aria-label="Top 6 services by billed amount"
                  className="flex flex-col gap-sm"
                >
                  {serviceItems.map((item, idx) => {
                    const widthPct = Math.max(4, Math.round((item.amount / maxServiceAmount) * 100));
                    const barColor = idx < 2 ? "#1F8A2E" : "#86C98F";
                    return (
                      <li
                        key={item.service}
                        title={`Billed amount: ${formatUGX(item.amount)}`}
                        className="flex flex-col gap-1"
                      >
                        <div className="flex items-center justify-between gap-sm font-caption text-caption">
                          <span className="truncate text-text-primary">{item.service}</span>
                          <span className="shrink-0 font-body text-body-medium tabular-nums text-text-primary">
                            {formatUGX(item.amount)}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-sm bg-surface-subtle">
                          <div
                            className="h-full rounded-sm"
                            style={{ width: `${widthPct}%`, backgroundColor: barColor }}
                            aria-hidden="true"
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <table className="sr-only">
                  <caption>Revenue by service (Billed amount)</caption>
                  <thead>
                    <tr>
                      <th>Service</th>
                      <th>Billed amount (UGX)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {serviceItems.map((item) => (
                      <tr key={item.service}>
                        <td>{item.service}</td>
                        <td>{item.amount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>

          <div className="flex justify-end border-t border-border pt-sm">
            <Link to="/reports" className="font-label text-label-sm text-primary hover:underline">
              View report &rarr;
            </Link>
          </div>
        </article>

        {/* Card (d): Insurance mix */}
        <article className="flex flex-col justify-between gap-md rounded border border-border bg-surface p-lg">
          <div className="flex flex-col gap-md">
            <div className="flex flex-col gap-0.5">
              <TitleWithInfo
                title="Insurance mix"
                info="Current patients with an active insurance record grouped by insurer (top 4, Other), plus Self-pay patients."
              />
              <span className="font-caption text-caption text-text-muted">Current patients</span>
              <p className="mt-xs font-caption text-caption text-text-secondary">
                {isLoading ? "Loading insurance coverage..." : insuranceTakeaway}
              </p>
            </div>

            {isLoading ? (
              <CardSkeleton heightClass="h-56" />
            ) : isError || !insuranceMix ? (
              <CardError title="Insurance mix" onRetry={retry} />
            ) : insuranceMix.total_patients === 0 ? (
              <CardEmpty message="No patients registered yet" />
            ) : (
              <>
                <div
                  role="img"
                  aria-label={`Insurance mix. ${insuranceTakeaway}`}
                  className="flex flex-col items-center gap-md"
                >
                  <div className="relative h-36 w-36 shrink-0">
                    <ChartContainer config={INSURANCE_CONFIG} className="h-36 w-36">
                      <PieChart>
                        <ChartTooltip
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const item = payload[0].payload as { name: string; value: number };
                            return (
                              <div className="rounded bg-[#0F172A] px-sm py-xs font-label text-label-sm tabular-nums text-white">
                                {item.name}: {item.value}
                              </div>
                            );
                          }}
                        />
                        <Pie
                          data={insuranceChartRows}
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
                          {insuranceChartRows.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ChartContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="font-display text-section-title tabular-nums text-text-primary">
                        {insuranceMix.insured_count}
                      </span>
                      <span className="font-caption text-caption text-text-secondary">insured</span>
                    </div>
                  </div>

                  <ul className="flex w-full flex-col gap-xs font-caption text-caption">
                    {insuranceChartRows.map((item) => (
                      <li key={item.name} className="flex items-center justify-between gap-sm">
                        <span className="inline-flex min-w-0 items-center gap-xs text-text-secondary">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: item.color }}
                            aria-hidden="true"
                          />
                          <span className="truncate">{item.name}</span>
                        </span>
                        <span className="shrink-0 font-body text-body-medium tabular-nums text-text-primary">
                          {item.value}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <table className="sr-only">
                  <caption>Insurance mix (Current patients)</caption>
                  <thead>
                    <tr>
                      <th>Insurer</th>
                      <th>Patients</th>
                    </tr>
                  </thead>
                  <tbody>
                    {insuranceChartRows.map((row) => (
                      <tr key={row.name}>
                        <td>{row.name}</td>
                        <td>{row.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>

          <div className="flex justify-end border-t border-border pt-sm">
            <Link to="/patients" className="font-label text-label-sm text-primary hover:underline">
              View list &rarr;
            </Link>
          </div>
        </article>
      </div>
    </section>
  );
}
