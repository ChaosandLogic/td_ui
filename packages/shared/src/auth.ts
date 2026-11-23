import { z } from "zod";

export const Role = z.enum(["admin", "user"]);
export type Role = z.infer<typeof Role>;

export const ADMIN_PIN_MIN_LENGTH = 4;

export const AuthStatusSchema = z.object({
  role: Role,
  /** False until an admin PIN has been set; /admin then offers to set one. */
  pinSet: z.boolean(),
});
export type AuthStatus = z.infer<typeof AuthStatusSchema>;

export const LoginSchema = z.object({
  pin: z.string().min(1),
});
export type Login = z.infer<typeof LoginSchema>;

/** First-time setup needs no currentPin; changing an existing PIN does. */
export const SetPinSchema = z.object({
  pin: z.string().min(ADMIN_PIN_MIN_LENGTH),
  currentPin: z.string().optional(),
});
export type SetPin = z.infer<typeof SetPinSchema>;
