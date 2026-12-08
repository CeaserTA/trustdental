import { describe, expect, it } from "vitest";
import {
  changePasswordSchema,
  createUserSchema,
  loginSchema,
  resetPasswordSchema,
} from "../auth-schemas";

describe("auth and user Zod validation schemas", () => {
  it("validates login credentials", () => {
    expect(
      loginSchema.safeParse({ email: "admin@trustdental.ug", password: "Password123!" }).success
    ).toBe(true);
    expect(loginSchema.safeParse({ email: "bad-email", password: "" }).success).toBe(false);
  });

  it("enforces password confirmation and difference on changePasswordSchema", () => {
    const mismatch = changePasswordSchema.safeParse({
      current_password: "Password123!",
      password: "NewPassword123!",
      password_confirmation: "Different123!",
    });
    expect(mismatch.success).toBe(false);

    const sameAsCurrent = changePasswordSchema.safeParse({
      current_password: "Password123!",
      password: "Password123!",
      password_confirmation: "Password123!",
    });
    expect(sameAsCurrent.success).toBe(false);

    const valid = changePasswordSchema.safeParse({
      current_password: "Password123!",
      password: "NewPassword123!",
      password_confirmation: "NewPassword123!",
    });
    expect(valid.success).toBe(true);
  });

  it("validates reset password token and matching passwords", () => {
    expect(
      resetPasswordSchema.safeParse({
        email: "brenda.nakato@trustdental.ug",
        token: "td-reset-1234",
        password: "NewPassword123!",
        password_confirmation: "NewPassword123!",
      }).success
    ).toBe(true);

    expect(
      resetPasswordSchema.safeParse({
        email: "brenda.nakato@trustdental.ug",
        token: "",
        password: "short",
        password_confirmation: "short",
      }).success
    ).toBe(false);
  });

  it("validates staff creation payload and allowed roles", () => {
    expect(
      createUserSchema.safeParse({
        name: "Dr. Wasswa Peter",
        email: "peter.wasswa@trustdental.ug",
        phone: "+256 772 300 400",
        role: "dentist",
        password: "TempPassword1!",
      }).success
    ).toBe(true);

    expect(
      createUserSchema.safeParse({
        name: "A",
        email: "not-an-email",
        phone: "123",
        role: "superadmin",
        password: "123",
      }).success
    ).toBe(false);
  });
});
