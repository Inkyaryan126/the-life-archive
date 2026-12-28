"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { checkRateLimit, extractClientIp } from "@/lib/rate-limit";
import { getSiteUrl } from "@/lib/qr";
import { buildStarterSignupCallback, validateStarterSignup } from "@/lib/starter-signup";

const unavailable = "Account creation is temporarily unavailable. Please try again later.";

function errorPath(message: string) {
  return "/signup?error=" + encodeURIComponent(message);
}

export async function starterSignupAction(formData: FormData) {
  const input = validateStarterSignup(formData.get("email"), formData.get("password"));
  if (!input.ok) redirect(errorPath(input.message));
  const ip = extractClientIp(await headers());
  const ipLimit = await checkRateLimit({ identifier: "starter-signup-ip:" + ip, limit: 10, windowSeconds: 3600, failClosed: true });
  if (!ipLimit.allowed) redirect(errorPath("Please wait before trying again."));
  const emailLimit = await checkRateLimit({ identifier: "starter-signup-email:" + input.email, limit: 3, windowSeconds: 3600, failClosed: true });
  if (!emailLimit.allowed) redirect(errorPath("Please wait before trying again."));

  let outcome = "/signup?sent=1";
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signUp({
      email: input.email,
      password: input.password,
      options: { emailRedirectTo: buildStarterSignupCallback(getSiteUrl()), data: { acquisition_source: "starter_signup" } }
    });
    // Do not disclose whether an email already has an account. Never create
    // an archive or grant a session from this action before email verification.
    if (data.session) {
      await supabase.auth.signOut();
      outcome = errorPath(unavailable);
    } else if (error && !["user_already_exists", "email_exists"].includes(error.code ?? "")) {
      outcome = errorPath(unavailable);
    }
  } catch {
    outcome = errorPath(unavailable);
  }
  redirect(outcome);
}
