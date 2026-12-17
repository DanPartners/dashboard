import { graphql } from "./graphql-client";
import type { CopyKey } from "./i18n";

/**
 * Settings, Account (RK, 17 Dec 2026, DAN-161): the owner's password, Dan
 * Plan and signing out. The password is changed on the shop's owner API
 * (`changePassword`), which ends every other sign-in and connected app and
 * keeps this one.
 */

/** The cloud's own rule for a password (the new-password screen says the same). */
export const MIN_PASSWORD = 10;

export type PasswordChange = { current: string; next: string; again: string };

/** What is wrong with the form before the cloud is asked, or null. */
export function passwordChangeProblem({ current, next, again }: PasswordChange): CopyKey | null {
  if (!current) return "accountCurrentNeeded";
  if (next.length < MIN_PASSWORD) return "errPasswordWeak";
  if (next !== again) return "newPasswordMismatch";
  if (next === current) return "accountSamePassword";
  return null;
}

const CHANGE = "mutation ChangePassword($current: String!, $next: String!) { changePassword(currentPassword: $current, newPassword: $next) }";

/** Changes the owner's password. The cloud's refusals come back as a DanError with its code. */
export async function changePassword(cloudUrl: string, token: string, current: string, next: string): Promise<void> {
  await graphql<{ changePassword: boolean }>(cloudUrl, CHANGE, { current, next }, { token });
}
