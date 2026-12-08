import { describe, expect, it } from "vitest";
import { ApiError } from "@/api/client";
import { getFieldErrors, getPlainErrorMessage } from "../api-errors";

describe("api-errors helpers", () => {
  it("returns explicit API messages when provided", () => {
    const err = new ApiError(403, {
      message: "This account has been deactivated. Contact the clinic administrator.",
    });
    expect(getPlainErrorMessage(err)).toBe(
      "This account has been deactivated. Contact the clinic administrator."
    );
  });

  it("falls back to plain-language defaults for 401, 403, 422, 429", () => {
    expect(getPlainErrorMessage(new ApiError(401, { message: "" }))).toContain("session has expired");
    expect(getPlainErrorMessage(new ApiError(403, { message: "" }))).toContain("permission");
    expect(getPlainErrorMessage(new ApiError(422, { message: "" }))).toContain("highlighted fields");
    expect(getPlainErrorMessage(new ApiError(429, { message: "" }))).toContain("Too many attempts");
  });

  it("extracts first field error per field from 422 responses", () => {
    const err = new ApiError(422, {
      message: "Invalid",
      errors: {
        email: ["A staff account with this email already exists.", "Extra error"],
        password: ["Too short"],
      },
    });
    expect(getFieldErrors(err)).toEqual({
      email: "A staff account with this email already exists.",
      password: "Too short",
    });
  });
});
