import Link from "next/link";
import { notFound } from "next/navigation";
import { RandomMemory } from "@/components/RandomMemory";
import { AccessPrompt } from "@/components/AccessPrompt";
import { DesignBackdrop } from "@/components/SiteDesign";
import { getAccountContext } from "@/lib/account";
import { getArchiveBySlug, getRandomMemory } from "@/lib/archive-data";

export const dynamic = "force-dynamic";

type RandomMemoryPageProps = {
  params: Promise<{
    slug: string;
  }>;
  searchParams?: Promise<{
    exclude?: string;
  }>;
};

export default async function RandomMemoryPage({
  params,
  searchParams
}: RandomMemoryPageProps) {
  const { slug } = await params;
  const resolvedSearchParams = await searchParams;
  const [archive, account] = await Promise.all([
    getArchiveBySlug(slug),
    getAccountContext()
  ]);

  if (!archive) {
    if (account.isConfigured && !account.user) {
      const returnPath = `/archive/${slug}/random`;

      return (
        <AccessPrompt
          eyebrow="Private archive"
          title="Sign in to reveal this memory."
          message="This archive is private. Only the archive owner and authorized members can view its memories."
          primaryHref={`/login?next=${encodeURIComponent(returnPath)}`}
          primaryLabel="Sign In"
        />
      );
    }

    notFound();
  }

  const memory = await getRandomMemory(slug, resolvedSearchParams?.exclude);
  const canAddMemory = account.archives.some((item) => item.slug === archive.slug);

  return (
    <main className="relative min-h-screen overflow-hidden px-5 py-6 text-archive-ivory sm:px-8">
      <DesignBackdrop />

      <div className="relative z-10 mx-auto max-w-3xl">
        <nav className="flex items-center justify-between">
          <Link href="/" className="text-lg font-semibold text-archive-ivory">
            The Life Archive Home
          </Link>
          <Link
            href={`/archive/${archive.slug}`}
            className="text-sm font-semibold text-archive-ivory/80 underline-offset-4 hover:underline hover:text-archive-gold"
          >
            Full archive
          </Link>
        </nav>

        <header className="py-12">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-archive-gold">
            {archive.personName}
          </p>
          <h1 className="mt-3 font-serif text-4xl leading-tight text-archive-ivory sm:text-5xl">
            {archive.memorialMode ? `Remembering ${archive.personName}` : "A memory from this life."}
          </h1>
        </header>

        {archive.memorialMode && archive.visibility === "public" && (
          <div className="mb-6 rounded-2xl border border-archive-gold/30 bg-white/[0.035] p-4">
            <p className="text-sm leading-6 text-archive-ivory/75">Did you know {archive.personName}? Help keep their story alive.</p>
            <Link href={`/archive/${archive.slug}/share-memory`} className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-archive-gold px-5 py-3 text-sm font-semibold text-archive-obsidian">Share a Memory</Link>
          </div>
        )}
        <RandomMemory
          archiveSlug={archive.slug}
          canAddMemory={canAddMemory}
          memory={memory}
        />
      </div>
    </main>
  );
}
