import { validatePassword } from "./auth-passwords";

export const STARTER_SIGNUP_NEXT = "/dashboard?welcome=starter";

export function validateStarterSignup(emailInput: unknown, passwordInput: unknown) {
  const email = typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
  const password = typeof passwordInput === "string" ? passwordInput : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false as const, message: "Enter a valid email address." };
  }
  const validation = validatePassword(password);
  if (!validation.ok) return { ok: false as const, message: validation.message };
  return { ok: true as const, email, password };
}

export function buildStarterSignupCallback(siteUrl: string) {
  const url = new URL("/auth/callback", siteUrl);
  url.searchParams.set("next", STARTER_SIGNUP_NEXT);
  return url.toString();
}
