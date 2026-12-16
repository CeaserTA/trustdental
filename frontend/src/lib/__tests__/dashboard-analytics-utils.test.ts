import { beforeEach, describe, expect, it } from "vitest";
import {
  buildInsuranceMixTakeaway,
  buildNetIncomeTakeaway,
  buildNoShowTakeaway,
  formatCompactUgx,
  loadAnalyticsRange,
  saveAnalyticsRange,
} from "../dashboard-analytics-utils";

describe("admin dashboard analytics helpers and localStorage persistence", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("defaults to this_month when storage is empty and persists per user", () => {
    expect(loadAnalyticsRange(1)).toBe("this_month");

    saveAnalyticsRange(1, "3m");
    expect(loadAnalyticsRange(1)).toBe("3m");
    expect(loadAnalyticsRange(2)).toBe("this_month");

    window.localStorage.setItem("td_admin_dashboard_analytics_range_1", "bad_value");
    expect(loadAnalyticsRange(1)).toBe("this_month");
  });

  it("formats compact UGX labels cleanly", () => {
    expect(formatCompactUgx(0)).toBe("0");
    expect(formatCompactUgx(450000)).toBe("450K");
    expect(formatCompactUgx(3100000)).toBe("3.1M");
    expect(formatCompactUgx(4000000)).toBe("4M");
  });

  it("builds positive and negative net income takeaways", () => {
    expect(buildNetIncomeTakeaway(3100000)).toEqual({
      isNegative: false,
      prefix: "Net income ",
      amountLabel: "UGX 3.1M",
      suffix: " this month.",
    });

    expect(buildNetIncomeTakeaway(-450000)).toEqual({
      isNegative: true,
      prefix: "Expenses exceeded revenue by ",
      amountLabel: "UGX 450K",
      suffix: " this month.",
    });
  });

  it("builds no-show and insurance mix takeaways including zero cases", () => {
    expect(buildNoShowTakeaway(null, 0)).toBe("No appointments yet.");
    expect(buildNoShowTakeaway(6.8, 100)).toBe("No-shows were 6.8% of appointments.");
    expect(buildInsuranceMixTakeaway(0, 0)).toBe("No patients registered yet.");
    expect(buildInsuranceMixTakeaway(39, 248)).toBe(
      "39% of patients have active insurance cover."
    );
  });
});
