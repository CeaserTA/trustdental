import { describe, expect, it } from "vitest";
import {
  calculateAge,
  formatDate,
  formatDateTime,
  formatPhoneUG,
  formatTime,
  formatUGX,
  parseUGX,
} from "../formatters";

describe("formatters", () => {
  it("formats whole-shilling UGX amounts cleanly", () => {
    expect(formatUGX(150000)).toBe("UGX 150,000");
    expect(formatUGX(0)).toBe("UGX 0");
    expect(formatUGX(-280000)).toBe("- UGX 280,000");
  });

  it("parses formatted UGX strings back to integer shillings", () => {
    expect(parseUGX("UGX 180,000")).toBe(180000);
    expect(parseUGX("45,000")).toBe(45000);
    expect(parseUGX("")).toBe(0);
  });

  it("formats dates and times consistently", () => {
    const sample = new Date(2026, 11, 8, 9, 30); // 8 Dec 2026 09:30 local
    expect(formatDate(sample)).toBe("08 Dec 2026");
    expect(formatTime(sample)).toBe("09:30");
    expect(formatDateTime(sample)).toBe("08 Dec 2026 · 09:30");
    expect(formatDate(null)).toBe("—");
  });

  it("calculates patient age accurately", () => {
    const ref = new Date(2026, 11, 8);
    expect(calculateAge("1992-03-12", ref)).toBe(34);
    expect(calculateAge("1992-12-20", ref)).toBe(33);
    expect(calculateAge(null, ref)).toBeNull();
  });

  it("formats Ugandan phone numbers", () => {
    expect(formatPhoneUG("+256772123456")).toBe("+256 772 123 456");
    expect(formatPhoneUG("0772123456")).toBe("+256 772 123 456");
    expect(formatPhoneUG(null)).toBe("—");
  });
});
