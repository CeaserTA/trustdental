import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid staff email address."),
  password: z.string().min(1, "Enter your password."),
});

export type LoginFormValues = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Enter a valid staff email address."),
});

export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    email: z.string().trim().email("Enter a valid staff email address."),
    token: z.string().trim().min(1, "Enter the reset code from your email."),
    password: z.string().min(8, "New password must be at least 8 characters."),
    password_confirmation: z.string().min(1, "Confirm your new password."),
  })
  .refine((data) => data.password === data.password_confirmation, {
    message: "Passwords do not match.",
    path: ["password_confirmation"],
  });

export type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>;

export const changePasswordSchema = z
  .object({
    current_password: z.string().min(1, "Enter your current password."),
    password: z.string().min(8, "New password must be at least 8 characters."),
    password_confirmation: z.string().min(1, "Confirm your new password."),
  })
  .refine((data) => data.password === data.password_confirmation, {
    message: "Passwords do not match.",
    path: ["password_confirmation"],
  })
  .refine((data) => data.password !== data.current_password, {
    message: "New password must be different from your current password.",
    path: ["password"],
  });

export type ChangePasswordFormValues = z.infer<typeof changePasswordSchema>;

const roleEnum = z.enum(["admin", "dentist", "receptionist", "accountant"], {
  errorMap: () => ({ message: "Select a staff role." }),
});

export const createUserSchema = z.object({
  name: z.string().trim().min(2, "Enter the staff member's full name."),
  email: z.string().trim().email("Enter a valid staff email address."),
  phone: z
    .string()
    .trim()
    .min(9, "Enter a valid Ugandan phone number (e.g. +256 772 123 456)."),
  role: roleEnum,
  password: z.string().min(8, "Temporary password must be at least 8 characters."),
});

export type CreateUserFormValues = z.infer<typeof createUserSchema>;

export const editUserSchema = z.object({
  name: z.string().trim().min(2, "Enter the staff member's full name."),
  email: z.string().trim().email("Enter a valid staff email address."),
  phone: z
    .string()
    .trim()
    .min(9, "Enter a valid Ugandan phone number (e.g. +256 772 123 456)."),
  role: roleEnum,
});

export type EditUserFormValues = z.infer<typeof editUserSchema>;

export const adminResetPasswordSchema = z
  .object({
    password: z.string().min(8, "Temporary password must be at least 8 characters."),
    password_confirmation: z.string().min(1, "Confirm the temporary password."),
  })
  .refine((data) => data.password === data.password_confirmation, {
    message: "Passwords do not match.",
    path: ["password_confirmation"],
  });

export type AdminResetPasswordFormValues = z.infer<typeof adminResetPasswordSchema>;
