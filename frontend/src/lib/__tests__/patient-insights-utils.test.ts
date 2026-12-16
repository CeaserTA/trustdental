import { beforeEach, describe, expect, it } from "vitest";
import {
  buildAgeDistributionTakeaway,
  buildGenderTakeaway,
  buildNewPatientsTakeaway,
  buildRegistrationSourceTakeaway,
  computeGrowthPct,
  loadInsightsPrefs,
  saveInsightsPrefs,
} from "../patient-insights-utils";

describe("patient insights helpers and localStorage persistence", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("returns default prefs when localStorage is empty and persists per user", () => {
    expect(loadInsightsPrefs(7)).toEqual({ range: "12m", collapsed: false });

    saveInsightsPrefs(7, { range: "3m", collapsed: true });
    expect(loadInsightsPrefs(7)).toEqual({ range: "3m", collapsed: true });
    expect(loadInsightsPrefs(99)).toEqual({ range: "12m", collapsed: false });

    // Corrupted JSON falls back cleanly
    window.localStorage.setItem("td_patients_insights_prefs_7", "{bad json");
    expect(loadInsightsPrefs(7)).toEqual({ range: "12m", collapsed: false });
  });

  it("computes growth percentages and takeaways for zero, increase, decrease, and weekly", () => {
    expect(computeGrowthPct(10, 0)).toBeNull();
    expect(computeGrowthPct(33, 27)).toBe(22);
    expect(computeGrowthPct(20, 25)).toBe(-20);

    expect(
      buildNewPatientsTakeaway(
        [
          { period_start: "2026-11-01", label: "Nov", count: 27 },
          { period_start: "2026-12-01", label: "Dec", count: 33 },
        ],
        27,
        "monthly"
      )
    ).toBe("33 new patients in December, up 22% on November.");

    expect(
      buildNewPatientsTakeaway(
        [
          { period_start: "2026-11-01", label: "Nov", count: 0 },
          { period_start: "2026-12-01", label: "Dec", count: 12 },
        ],
        0,
        "monthly"
      )
    ).toBe("12 new patients in December.");

    expect(
      buildNewPatientsTakeaway(
        [
          { period_start: "2026-12-07", label: "7 Dec", count: 10 },
          { period_start: "2026-12-14", label: "14 Dec", count: 7 },
        ],
        10,
        "weekly"
      )
    ).toBe("7 new patients this week, down 30% on last week.");
  });

  it("builds registration source, age distribution, and gender takeaways", () => {
    expect(
      buildRegistrationSourceTakeaway(
        {
          series: [{ period_start: "2026-12-01", label: "Dec", walk_in: 10, website: 0, other: 0 }],
          totals: { walk_in: 10, website: 0, other: 0, total: 10 },
          percentages: { walk_in: 100, website: 0, other: 0 },
        },
        "monthly"
      )
    ).toBe("No website registrations yet.");

    expect(
      buildRegistrationSourceTakeaway(
        {
          series: [
            { period_start: "2026-11-01", label: "Nov", walk_in: 20, website: 4, other: 1 },
            { period_start: "2026-12-01", label: "Dec", walk_in: 25, website: 7, other: 1 },
          ],
          totals: { walk_in: 45, website: 11, other: 2, total: 58 },
          percentages: { walk_in: 78, website: 19, other: 3 },
        },
        "monthly"
      )
    ).toBe("Website registrations grew to 7 in December.");

    expect(
      buildAgeDistributionTakeaway([
        { key: "0-12", label: "0–12", count: 31 },
        { key: "13-17", label: "13–17", count: 18 },
        { key: "18-59", label: "18–59", count: 168 },
        { key: "60+", label: "60+", count: 29 },
        { key: "not_recorded", label: "Not recorded", count: 2 },
      ])
    ).toEqual({
      text: "Working-age adults (18–59) account for 68% of records.",
      largestKey: "18-59",
    });

    expect(buildGenderTakeaway({ female: 136, male: 112, not_recorded: 0, total: 248 })).toBe(
      "55% of patients are female."
    );
  });
});
