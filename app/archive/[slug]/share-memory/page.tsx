import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicMemorialMemoryForm } from "@/components/PublicMemorialMemoryForm";
import { DesignBackdrop } from "@/components/SiteDesign";
import { getArchiveBySlug } from "@/lib/archive-data";

export const dynamic = "force-dynamic";

export default async function ShareMemorialMemoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const archive = await getArchiveBySlug(slug);
  if (!archive?.memorialMode || archive.visibility !== "public") notFound();
  return (
    <main className="relative min-h-screen bg-archive-obsidian px-4 py-8 text-archive-ivory">
      <DesignBackdrop />
      <div className="relative z-10 mx-auto max-w-xl">
        <Link href={`/archive/${archive.slug}/random`} className="text-sm font-semibold text-archive-gold">← Discover another memory</Link>
        <h1 className="mt-6 font-serif text-4xl">Share a Memory of {archive.personName}</h1>
        <p className="mt-3 text-archive-ivory/75 leading-7">No story is too small. Share a moment, a laugh, a lesson or something you never want forgotten.</p>
        <PublicMemorialMemoryForm archiveSlug={archive.slug} personName={archive.personName} />
        <Link href={`/archive/${archive.slug}`} className="mt-6 inline-block text-sm font-semibold text-archive-gold">Explore the full memorial</Link>
      </div>
    </main>
  );
}
