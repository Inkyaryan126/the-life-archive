"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { submitPublicMemoryAction } from "@/app/archive/[slug]/actions";

export function PublicMemorialMemoryForm({ archiveSlug, personName }: { archiveSlug: string; personName: string }) {
  const [loading, setLoading] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState("");
  const [memoryId, setMemoryId] = useState("");
  const fieldClass = "w-full rounded-lg border border-archive-gold/40 bg-black/25 px-4 py-3 text-base text-archive-ivory placeholder:text-archive-ivory/55 focus:outline-none focus:ring-2 focus:ring-archive-gold";
  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current) return;
    const data = new FormData(event.currentTarget);
    const photo = data.get("photo") as File | null;
    if (photo && photo.size > 3 * 1024 * 1024) {
      setError("Please choose a photo under 3 MB.");
      return;
    }
    submitting.current = true;
    setLoading(true);
    setError("");
    try {
      const result = await submitPublicMemoryAction(archiveSlug, data);
      if ("error" in result) setError(result.error);
      else setMemoryId(result.memoryId);
    } catch {
      setError("We couldn't save your memory. Please try again.");
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };
  if (memoryId) return (
    <section className="mt-6 rounded-2xl border border-archive-gold/40 bg-white/[0.06] p-5" role="status">
      <h2 className="font-serif text-2xl text-archive-gold">Your memory is preserved.</h2>
      <p className="mt-3 leading-7 text-archive-ivory">It is now part of {personName}&apos;s archive and can appear when someone scans the QR code.</p>
      <Link className="mt-5 block rounded-full bg-archive-gold px-5 py-3 text-center font-bold text-archive-obsidian" href={`/archive/${archiveSlug}/memories/${memoryId}`}>View your memory</Link>
    </section>
  );
  return (
    <form onSubmit={handleSubmit} className="mt-6 grid gap-5 rounded-2xl border border-archive-gold/35 bg-archive-obsidian/90 p-5">
      <label className="grid gap-2 text-base font-semibold text-archive-ivory">Your name
        <input name="name" required maxLength={120} autoComplete="name" placeholder="First name or nickname" className={fieldClass} disabled={loading} />
      </label>
      <label className="grid gap-2 text-base font-semibold text-archive-ivory">Your memory
        <textarea name="memory" maxLength={4000} rows={5} placeholder={`Tell us something you remember about ${personName}...`} className={fieldClass} disabled={loading} />
      </label>
      <label className="grid gap-2 text-base font-semibold text-archive-ivory">Add a photo (optional)
        <input name="photo" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" className={fieldClass} disabled={loading} />
        <span className="text-sm font-normal text-archive-ivory/75">JPG, PNG, WebP, GIF or AVIF, up to 3 MB.</span>
      </label>
      <p className="text-sm leading-6 text-archive-ivory/80">Your name, memory and any photo will be public and added directly to the QR code&apos;s random memory rotation. Only share what you&apos;re comfortable making public.</p>
      {error ? <p role="alert" className="rounded-lg border border-red-400/40 bg-red-950/40 p-3 text-sm text-red-100">{error}</p> : null}
      <button type="submit" disabled={loading} className="min-h-12 rounded-full bg-archive-gold px-5 py-3 font-bold text-archive-obsidian disabled:opacity-60">{loading ? "Preserving memory..." : "Preserve Memory"}</button>
    </form>
  );
}
