import { describe, expect, it } from "vitest";
import { can } from "../permissions";

describe("can(role, action) permission matrix", () => {
  it("grants Admin full access across modules", () => {
    expect(can("admin", "users.manage")).toBe(true);
    expect(can("admin", "settings.manage")).toBe(true);
    expect(can("admin", "clinical.records.edit")).toBe(true);
    expect(can("admin", "audit.view_all")).toBe(true);
    expect(can("admin", "billing.void_refund")).toBe(true);
  });

  it("blocks Accountant from clinical records, medical history, and files", () => {
    expect(can("accountant", "clinical.history.view")).toBe(false);
    expect(can("accountant", "clinical.records.view")).toBe(false);
    expect(can("accountant", "files.view")).toBe(false);
    expect(can("accountant", "patients.create")).toBe(false);
    expect(can("accountant", "patients.view")).toBe(true);
    expect(can("accountant", "billing.void_refund")).toBe(true);
    expect(can("accountant", "reports.view")).toBe(true);
    expect(can("accountant", "audit.view_financial")).toBe(true);
    expect(can("accountant", "audit.view_all")).toBe(false);
  });

  it("allows Dentist clinical access and blocks billing, reports, and booking requests", () => {
    expect(can("dentist", "clinical.history.edit")).toBe(true);
    expect(can("dentist", "clinical.records.edit")).toBe(true);
    expect(can("dentist", "files.upload_clinical")).toBe(true);
    expect(can("dentist", "appointments.edit_own")).toBe(true);
    expect(can("dentist", "appointments.edit_all")).toBe(false);
    expect(can("dentist", "billing.view")).toBe(false);
    expect(can("dentist", "billing.take_payment")).toBe(false);
    expect(can("dentist", "reports.view")).toBe(false);
    expect(can("dentist", "sms.view_logs")).toBe(false);
  });

  it("allows Receptionist front-desk tasks and document upload, but blocks clinical edits and voids", () => {
    expect(can("receptionist", "patients.create")).toBe(true);
    expect(can("receptionist", "appointments.create")).toBe(true);
    expect(can("receptionist", "clinical.history.view")).toBe(false);
    expect(can("receptionist", "clinical.history.edit")).toBe(false);
    expect(can("receptionist", "files.upload_document")).toBe(true);
    expect(can("receptionist", "files.upload_clinical")).toBe(false);
    expect(can("receptionist", "billing.take_payment")).toBe(true);
    expect(can("receptionist", "billing.request_discount")).toBe(true);
    expect(can("receptionist", "billing.void_refund")).toBe(false);
    expect(can("receptionist", "sms.send")).toBe(true);
    expect(can("receptionist", "sms.manage_templates")).toBe(false);
  });

  it("returns false when role is missing", () => {
    expect(can(null, "patients.view")).toBe(false);
    expect(can(undefined, "patients.view")).toBe(false);
  });

  it.each([
    ["admin", true, true, true],
    ["receptionist", true, true, false],
    ["dentist", false, false, false],
    ["accountant", false, false, false],
  ] as const)("enforces W3 booking and website actions for %s", (role, view, manage, website) => {
    expect(can(role, "booking_requests.view")).toBe(view);
    expect(can(role, "booking_requests.manage")).toBe(manage);
    expect(can(role, "website.manage")).toBe(website);
  });

  it.each([
    ["admin", true, true, true, true, true],
    ["receptionist", true, false, true, true, false],
    ["dentist", true, false, false, false, false],
    ["accountant", false, false, false, false, false],
  ] as const)(
    "enforces dentist schedule permissions for %s",
    (role, view, editWeekly, editRoster, editTimeOff, manageTemplates) => {
      expect(can(role, "schedules.view")).toBe(view);
      expect(can(role, "schedules.edit_weekly")).toBe(editWeekly);
      expect(can(role, "schedules.edit_roster")).toBe(editRoster);
      expect(can(role, "schedules.edit_time_off")).toBe(editTimeOff);
      expect(can(role, "shift_templates.manage")).toBe(manageTemplates);
    }
  );
});
