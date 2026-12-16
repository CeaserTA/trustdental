import { describe, expect, it } from "vitest";
import {
  emergencyContactSchema,
  normalizePhoneDigits,
  patientFormSchema,
} from "../patient-schemas";
import { normalizeUgandaPhone } from "../phone-validation";

describe("patient schemas and duplicate normalization", () => {
  it("allows fast registration with only essential fields", () => {
    const res = patientFormSchema.safeParse({
      first_name: "Grace",
      last_name: "Namukasa",
      date_of_birth: "1992-03-12",
      gender: "female",
      phone: "+256 772 123 456",
    });
    expect(res.success).toBe(true);
  });

  it("rejects missing required fields or invalid email", () => {
    expect(
      patientFormSchema.safeParse({
        first_name: "G",
        last_name: "",
        date_of_birth: "",
        gender: "female",
        phone: "123",
      }).success
    ).toBe(false);

    expect(
      patientFormSchema.safeParse({
        first_name: "Grace",
        last_name: "Namukasa",
        date_of_birth: "1992-03-12",
        gender: "female",
        phone: "+256 772 123 456",
        email: "not-an-email",
      }).success
    ).toBe(false);
  });

  it("validates emergency contacts", () => {
    expect(
      emergencyContactSchema.safeParse({
        name: "Ssekitoleko Joseph",
        relationship: "Spouse",
        phone: "+256 772 884 310",
      }).success
    ).toBe(true);

    expect(
      emergencyContactSchema.safeParse({
        name: "S",
        relationship: "",
        phone: "12",
      }).success
    ).toBe(false);
  });

  it("normalizes local 07xx and +256 7xx numbers identically for duplicate matching", () => {
    expect(normalizePhoneDigits("0772 123 456")).toBe("256772123456");
    expect(normalizePhoneDigits("+256 772 123 456")).toBe("256772123456");
  });

  it("enforces strict Ugandan phone numbers (rejects letters and wrong lengths)", () => {
    const base = {
      first_name: "Grace",
      last_name: "Namukasa",
      date_of_birth: "1992-03-12",
      gender: "female" as const,
    };

    for (const valid of ["0784136204", "0784 136 204", "+256 784 136 204", "+256784136204", "0312 260 880"]) {
      expect(patientFormSchema.safeParse({ ...base, phone: valid }).success).toBe(true);
    }

    for (const invalid of ["+256 UYIOOOWOORRRR", "078413620", "07841362045", "+256 784 136 2045", "1234567890"]) {
      expect(patientFormSchema.safeParse({ ...base, phone: invalid }).success).toBe(false);
    }
  });

  it("normalizes valid Ugandan phone numbers to +256XXXXXXXXX", () => {
    expect(normalizeUgandaPhone("0784136204")).toBe("+256784136204");
    expect(normalizeUgandaPhone("0784 136 204")).toBe("+256784136204");
    expect(normalizeUgandaPhone("256784136204")).toBe("+256784136204");
    expect(normalizeUgandaPhone("+256 784 136 204")).toBe("+256784136204");
    expect(normalizeUgandaPhone("+256 UYIOOOWOORRRR")).toBe("+256 UYIOOOWOORRRR");
  });
});
