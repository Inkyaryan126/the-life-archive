import assert from "node:assert/strict";
import { validateStarterSignup, buildStarterSignupCallback } from "../lib/starter-signup";
import fs from "node:fs";
import { checkRateLimit } from "../lib/rate-limit";

assert.deepEqual(validateStarterSignup("  Example@Example.com ", "StrongPass123"), { ok: true, email: "example@example.com", password: "StrongPass123" });
assert.equal(validateStarterSignup("not-an-email", "StrongPass123").ok, false);
assert.equal(validateStarterSignup("a@b.com", "short").ok, false);
assert.equal(validateStarterSignup("a@b.com", "lowercase123").ok, false);
assert.equal(validateStarterSignup("a@b.com", "A".repeat(129)).ok, false);
const callback = new URL(buildStarterSignupCallback("https://thelifearchive.vip"));
assert.equal(callback.origin, "https://thelifearchive.vip");
assert.equal(callback.pathname, "/auth/callback");
assert.equal(callback.searchParams.get("next"), "/dashboard?welcome=starter");
const action = fs.readFileSync("app/signup/actions.ts", "utf8");
assert.equal((action.match(/failClosed: true/g) ?? []).length, 2);
assert.ok(action.includes("supabase.auth.signUp"));
assert.ok(action.includes("supabase.auth.signOut"));
assert.ok(!action.includes("createArchive("));
const signup = fs.readFileSync("app/signup/page.tsx", "utf8");
assert.ok(signup.includes('href="/legacy-question"'));
assert.ok(fs.readFileSync("app/login/page.tsx", "utf8").includes('href="/signup"'));
assert.ok(fs.readFileSync("app/page.tsx", "utf8").includes("/signup?source=homepage_hero"));
assert.ok(action.includes('acquisition_source: "starter_signup"'));
async function verifyMissingSecretFailsClosed() {
  const previous = process.env.RATE_LIMIT_HASH_SECRET;
  delete process.env.RATE_LIMIT_HASH_SECRET;
  try {
    assert.deepEqual(await checkRateLimit({ identifier: "starter-signup-ip:test", limit: 10, windowSeconds: 3600, failClosed: true }), { allowed: false });
    assert.deepEqual(await checkRateLimit({ identifier: "legacy-existing:test", limit: 10, windowSeconds: 3600 }), { allowed: true });
  } finally {
    if (previous !== undefined) process.env.RATE_LIMIT_HASH_SECRET = previous;
  }
  console.log("Starter signup validation and safety contracts passed");
}
verifyMissingSecretFailsClosed().catch(error => { console.error(error); process.exitCode = 1; });
