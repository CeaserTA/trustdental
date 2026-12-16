import type {
  PatientInsightsData,
  PatientInsightsGranularity,
  PatientInsightsRange,
} from "@/api/types";

export interface InsightsPrefs {
  range: PatientInsightsRange;
  collapsed: boolean;
}

const DEFAULT_PREFS: InsightsPrefs = {
  range: "12m",
  collapsed: false,
};

const VALID_RANGES: ReadonlySet<string> = new Set(["30d", "3m", "12m", "all"]);

export function insightsPrefsKey(userId: number | string | undefined): string {
  return `td_patients_insights_prefs_${userId ?? "anon"}`;
}

export function loadInsightsPrefs(userId: number | string | undefined): InsightsPrefs {
  try {
    const raw = window.localStorage.getItem(insightsPrefsKey(userId));
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<InsightsPrefs>;
    return {
      range: parsed.range && VALID_RANGES.has(parsed.range) ? parsed.range : DEFAULT_PREFS.range,
      collapsed: typeof parsed.collapsed === "boolean" ? parsed.collapsed : DEFAULT_PREFS.collapsed,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveInsightsPrefs(
  userId: number | string | undefined,
  prefs: InsightsPrefs
): void {
  try {
    window.localStorage.setItem(insightsPrefsKey(userId), JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

export function computeGrowthPct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

const FULL_MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function monthNameFromPeriodStart(periodStart: string): string {
  const monthIdx = Number(periodStart.slice(5, 7)) - 1;
  return FULL_MONTH_NAMES[monthIdx] ?? periodStart;
}

export function buildNewPatientsTakeaway(
  series: PatientInsightsData["new_patients"]["series"],
  previousPeriodCount: number,
  granularity: PatientInsightsGranularity
): string {
  if (series.length === 0) return "No new patients recorded in this range.";

  const latest = series[series.length - 1];
  const prevPoint = series.length >= 2 ? series[series.length - 2] : null;
  const prevCount = prevPoint ? prevPoint.count : previousPeriodCount;
  const pct = computeGrowthPct(latest.count, prevCount);
  const noun = latest.count === 1 ? "new patient" : "new patients";

  if (granularity === "weekly") {
    if (pct === null) {
      return `${latest.count} ${noun} this week.`;
    }
    if (pct === 0) {
      return `${latest.count} ${noun} this week, unchanged on last week.`;
    }
    const dir = pct > 0 ? "up" : "down";
    return `${latest.count} ${noun} this week, ${dir} ${Math.abs(pct)}% on last week.`;
  }

  const latestMonth = monthNameFromPeriodStart(latest.period_start);
  if (pct === null) {
    return `${latest.count} ${noun} in ${latestMonth}.`;
  }
  const prevMonth = prevPoint ? monthNameFromPeriodStart(prevPoint.period_start) : "the prior month";
  if (pct === 0) {
    return `${latest.count} ${noun} in ${latestMonth}, unchanged on ${prevMonth}.`;
  }
  const dir = pct > 0 ? "up" : "down";
  return `${latest.count} ${noun} in ${latestMonth}, ${dir} ${Math.abs(pct)}% on ${prevMonth}.`;
}

export function buildRegistrationSourceTakeaway(
  data: PatientInsightsData["registration_source"],
  granularity: PatientInsightsGranularity
): string {
  if (data.totals.website === 0) {
    return "No website registrations yet.";
  }
  const latest = data.series[data.series.length - 1];
  if (!latest) {
    return `${data.totals.website} website registrations in this range.`;
  }
  if (granularity === "weekly") {
    return `Website registrations reached ${latest.website} this week.`;
  }
  const latestMonth = monthNameFromPeriodStart(latest.period_start);
  const prev = data.series.length >= 2 ? data.series[data.series.length - 2] : null;
  if (prev && latest.website > prev.website) {
    return `Website registrations grew to ${latest.website} in ${latestMonth}.`;
  }
  return `${latest.website} website registration${latest.website === 1 ? "" : "s"} in ${latestMonth}.`;
}

const AGE_GROUP_DESCRIPTIONS: Record<string, string> = {
  "0-12": "Children (0–12)",
  "13-17": "Teens (13–17)",
  "18-59": "Working-age adults (18–59)",
  "60+": "Older adults (60+)",
  not_recorded: "Patients without a recorded age",
};

export function buildAgeDistributionTakeaway(
  groups: PatientInsightsData["age_distribution"]
): { text: string; largestKey: string } {
  const total = groups.reduce((s, g) => s + g.count, 0);
  if (total === 0) {
    return { text: "No patient age records yet.", largestKey: "18-59" };
  }
  const sorted = [...groups].sort((a, b) => b.count - a.count);
  const top = sorted[0];
  const share = Math.round((top.count / total) * 100);
  const name = AGE_GROUP_DESCRIPTIONS[top.key] ?? top.label;
  return {
    text: `${name} account for ${share}% of records.`,
    largestKey: top.key,
  };
}

export function buildGenderTakeaway(gender: PatientInsightsData["gender"]): string {
  if (gender.total === 0) return "No patient gender records yet.";
  const femalePct = Math.round((gender.female / gender.total) * 100);
  const malePct = Math.round((gender.male / gender.total) * 100);
  if (gender.female >= gender.male) {
    return `${femalePct}% of patients are female.`;
  }
  return `${malePct}% of patients are male.`;
}
