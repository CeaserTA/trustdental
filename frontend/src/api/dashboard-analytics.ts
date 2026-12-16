import { apiRequest } from "@/api/client";
import type { SingleResponse } from "@/api/types";

export type DashboardAnalyticsRange = "this_month" | "last_month" | "3m" | "12m";

export interface DashboardAnalyticsData {
  range: DashboardAnalyticsRange;
  range_start: string;
  range_end: string;
  revenue_expenses: {
    from: string;
    to: string;
    series: {
      period_start: string;
      label: string;
      revenue: number;
      expenses: number;
    }[];
    current_month_revenue: number;
    current_month_expenses: number;
    current_month_net: number;
  };
  appointment_outcomes: {
    granularity: "weekly" | "monthly";
    from: string;
    to: string;
    series: {
      period_start: string;
      label: string;
      completed: number;
      cancelled: number;
      no_show: number;
    }[];
    totals: {
      completed: number;
      cancelled: number;
      no_show: number;
      total: number;
    };
    no_show_rate: number | null;
  };
  revenue_by_service: {
    from: string;
    to: string;
    items: {
      service: string;
      amount: number;
    }[];
  };
  insurance_mix: {
    total_patients: number;
    insured_count: number;
    self_pay_count: number;
    insured_pct: number;
    insurers: {
      label: string;
      count: number;
    }[];
  };
}

export const dashboardAnalyticsApi = {
  get(range: DashboardAnalyticsRange = "this_month") {
    return apiRequest<SingleResponse<DashboardAnalyticsData>>("/dashboard/analytics", {
      method: "GET",
      module: "reports",
      query: { range },
    });
  },
};
