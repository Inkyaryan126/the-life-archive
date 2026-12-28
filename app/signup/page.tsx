import Link from "next/link";
import { redirect } from "next/navigation";
import { getAccountContext } from "@/lib/account";
import { FormButton } from "@/components/auth/FormButton";
import { starterSignupAction } from "./actions";

export const metadata = { title: "Create Your Free Account | The Life Archive" };

export default async function SignupPage({ searchParams }: { searchParams?: Promise<{ sent?: string; error?: string }> }) {
  const params = await searchParams;
  const account = await getAccountContext();
  if (account.user?.emailConfirmed) redirect("/dashboard");
  return (
    <main className="min-h-screen bg-archive-obsidian px-5 py-12 text-archive-ivory sm:py-20">
      <section className="mx-auto max-w-md rounded-3xl border border-archive-gold/25 bg-white/[0.04] p-6 shadow-luxury sm:p-9">
        <Link href="/" className="text-sm font-semibold text-archive-champagne">The Life Archive</Link>
        <h1 className="mt-5 font-serif text-4xl leading-tight">Your story deserves to survive.</h1>
        <p className="mt-3 text-base text-archive-ivory/75">Create your free account today and add your memories whenever you&apos;re ready.</p>
        {params?.sent === "1" ? (
          <div role="status" className="mt-6 rounded-xl border border-archive-gold/40 p-4">
            <h2 className="font-semibold text-archive-champagne">Check your email</h2>
            <p className="mt-2 text-sm">If the address is eligible, you&apos;ll receive a verification link. Check spam or junk. Already have an account? Sign in instead.</p>
          </div>
        ) : (
          <form action={starterSignupAction} className="mt-6 grid gap-4">
            {params?.error ? <p role="alert" className="rounded-xl border border-archive-gold/40 p-3 text-sm">{params.error}</p> : null}
            <label className="grid gap-2 text-sm font-semibold">Email address
              <input name="email" type="email" autoComplete="email" required maxLength={254} className="rounded-xl border border-archive-gold/30 bg-archive-obsidian p-3 text-base" />
            </label>
            <label className="grid gap-2 text-sm font-semibold">Password
              <input name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={128} className="rounded-xl border border-archive-gold/30 bg-archive-obsidian p-3 text-base" />
              <span className="font-normal text-archive-ivory/65">At least 10 characters with an uppercase letter, lowercase letter and number.</span>
            </label>
            <FormButton pendingText="Creating account..." className="rounded-full bg-archive-gold px-5 py-3 font-bold text-archive-obsidian">Create My Free Account</FormButton>
            <p className="text-sm text-archive-ivory/65">No purchase or recording required. Verify your email to begin.</p>
          </form>
        )}
        <div className="mt-6 grid gap-3 border-t border-archive-gold/20 pt-5 text-sm">
          <Link href="/login" className="text-archive-champagne underline">Already have an account? Sign in</Link>
          <Link href="/legacy-question" className="text-archive-champagne underline">Ready to leave your first memory? Answer the Legacy Question.</Link>
        </div>
      </section>
    </main>
  );
}
