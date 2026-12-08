import { describe, expect, it } from "vitest";
import {
  emergencyContactSchema,
  normalizePhoneDigits,
  patientFormSchema,
} from "../patient-schemas";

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
});
