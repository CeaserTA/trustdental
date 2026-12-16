import type { DashboardAnalyticsRange } from "@/api/dashboard-analytics";

const VALID_RANGES: ReadonlySet<string> = new Set([
  "this_month",
  "last_month",
  "3m",
  "12m",
]);

export function analyticsRangeKey(userId: number | string | undefined): string {
  return `td_admin_dashboard_analytics_range_${userId ?? "anon"}`;
}

export function loadAnalyticsRange(
  userId: number | string | undefined
): DashboardAnalyticsRange {
  try {
    const raw = window.localStorage.getItem(analyticsRangeKey(userId));
    if (raw && VALID_RANGES.has(raw)) {
      return raw as DashboardAnalyticsRange;
    }
    return "this_month";
  } catch {
    return "this_month";
  }
}

export function saveAnalyticsRange(
  userId: number | string | undefined,
  range: DashboardAnalyticsRange
): void {
  try {
    window.localStorage.setItem(analyticsRangeKey(userId), range);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function formatCompactUgx(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  if (abs >= 1_000_000_000) {
    const val = (abs / 1_000_000_000).toFixed(1).replace(/\.0$/, "");
    return `${sign}${val}B`;
  }
  if (abs >= 1_000_000) {
    const val = (abs / 1_000_000).toFixed(1).replace(/\.0$/, "");
    return `${sign}${val}M`;
  }
  if (abs >= 1_000) {
    const val = (abs / 1_000).toFixed(0);
    return `${sign}${val}K`;
  }
  return `${sign}${abs}`;
}

export function buildNetIncomeTakeaway(netIncome: number): {
  isNegative: boolean;
  prefix: string;
  amountLabel: string;
  suffix: string;
} {
  if (netIncome < 0) {
    return {
      isNegative: true,
      prefix: "Expenses exceeded revenue by ",
      amountLabel: `UGX ${formatCompactUgx(Math.abs(netIncome))}`,
      suffix: " this month.",
    };
  }
  return {
    isNegative: false,
    prefix: "Net income ",
    amountLabel: `UGX ${formatCompactUgx(netIncome)}`,
    suffix: " this month.",
  };
}

export function buildNoShowTakeaway(noShowRate: number | null, total: number): string {
  if (total === 0 || noShowRate === null) {
    return "No appointments yet.";
  }
  return `No-shows were ${noShowRate.toFixed(1)}% of appointments.`;
}

export function buildInsuranceMixTakeaway(insuredPct: number, totalPatients: number): string {
  if (totalPatients === 0) {
    return "No patients registered yet.";
  }
  return `${insuredPct}% of patients have active insurance cover.`;
}
