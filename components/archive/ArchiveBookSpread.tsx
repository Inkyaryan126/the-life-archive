"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { Memory } from "@/lib/types";
import {
  archiveSceneZones,
  getSceneZoneStyle
} from "./archiveSceneLayout";
import {
  archiveTocEntriesPerPage,
  getArchiveTocPageCount,
  getArchiveTocPageItems,
  getMemoryTypeLabel,
  trimArchiveText
} from "./archiveBookModel";

type ArchiveBookSpreadProps = {
  archiveSlug: string;
  personName: string;
  biography: string;
  portraitUrl: string;
  isLivingArchive: boolean;
  isOwner: boolean;
  chapters: Memory[];
  layout?: "desktop" | "mobile";
};

function PageWriting({
  children,
  className = "",
  mobile = false
}: {
  children: React.ReactNode;
  className?: string;
  mobile?: boolean;
}) {
  return (
    <div className={`relative w-full text-[#211509] ${mobile ? "rounded-xl border border-[#a37a39]/50 bg-[#f3dfb6] shadow-[0_8px_24px_rgba(0,0,0,0.32)]" : "h-full overflow-hidden bg-transparent"} ${className}`}>
      <div className={`relative z-10 bg-transparent ${mobile ? "" : "h-full"}`}>{children}</div>
    </div>
  );
}

export function ArchiveBookSpread({
  archiveSlug,
  personName,
  biography,
  portraitUrl,
  isLivingArchive,
  isOwner,
  chapters,
  layout = "desktop"
}: ArchiveBookSpreadProps) {
  const mobile = layout === "mobile";
  const [tocPageIndex, setTocPageIndex] = useState(0);
  const pageCount = useMemo(() => getArchiveTocPageCount(chapters), [chapters]);
  const visibleChapters = useMemo(
    () => getArchiveTocPageItems(chapters, tocPageIndex),
    [chapters, tocPageIndex]
  );
  const firstChapterNumber = tocPageIndex * archiveTocEntriesPerPage + 1;
  const storyEyebrow = isLivingArchive ? "The Living Story" : "In Memory";

  const leftPage = (
    <PageWriting mobile={mobile} className={mobile ? "px-5 py-7 text-center" : "px-[7%] pb-[8%] pt-[7.5%] text-center"}>
      <div className={`relative flex flex-col items-center text-center ${mobile ? "" : "h-full"}`}>
        <div
          className="pointer-events-none absolute bottom-[7%] left-1/2 h-[39%] w-[60%] -translate-x-1/2 opacity-[0.045] mix-blend-multiply"
          style={{
            WebkitMaskImage:
              "radial-gradient(circle at 50% 50%, black 0%, black 38%, transparent 76%)",
            maskImage:
              "radial-gradient(circle at 50% 50%, black 0%, black 38%, transparent 76%)"
          }}
        >
          <Image
            src={portraitUrl}
            alt=""
            fill
            sizes="18vw"
            className="object-cover"
            aria-hidden="true"
          />
        </div>
        <p className={`font-serif uppercase tracking-[0.2em] text-[#6f4a19] ${mobile ? "text-xs" : "text-[clamp(0.56rem,0.72vw,0.72rem)]"}`}>
          {storyEyebrow}
        </p>
        <h2 className={`max-w-full break-words font-serif leading-tight text-[#1e1308] ${mobile ? "mt-3 text-2xl" : "mt-[3%] text-[clamp(1rem,1.44vw,1.42rem)]"}`}>
          {personName}
        </h2>
        <div className={`relative z-10 ${mobile ? "mt-4 w-full" : "mt-[4%] min-h-0 flex-1 overflow-hidden"}`}>
          <p className={`mx-auto max-w-full whitespace-pre-line break-words font-serif text-[#2c1b0b] ${mobile ? "text-base leading-7" : "text-[clamp(0.62rem,0.78vw,0.84rem)] leading-[1.48]"}`}>
            {mobile ? biography : trimArchiveText(biography, 1350)}
          </p>
        </div>
        <div className={`relative z-10 shrink-0 text-center ${mobile ? "mt-8" : "mt-[4%]"}`}>
          <p className={`font-signature leading-none text-[#2a1809] ${mobile ? "text-3xl" : "text-[clamp(1.55rem,2.05vw,2.3rem)]"}`}>
            {personName}
          </p>
          <span className="mx-auto mt-2 block h-px w-20 bg-gradient-to-r from-transparent via-[#7d571f]/42 to-transparent" />
        </div>
      </div>
    </PageWriting>
  );

  const rightPage = (
    <PageWriting mobile={mobile} className={mobile ? "px-5 py-7" : "pb-[8%] pl-[8%] pr-[9%] pt-[8%]"}>
      <div className={`flex flex-col ${mobile ? "" : "h-full"}`}>
        <p className={`font-serif uppercase tracking-[0.18em] text-[#6f4a19] ${mobile ? "text-sm" : "text-[clamp(0.62rem,0.82vw,0.8rem)]"}`}>
          Table of Contents
        </p>
        <div className={mobile ? "mt-4 space-y-4" : "mt-[6%] min-h-0 flex-1 space-y-[4%] overflow-hidden"}>
          {chapters.length > 0 ? (
            visibleChapters.map((chapter, index) => (
              <Link
                key={chapter.id}
                href={`/archive/${archiveSlug}/memories/${chapter.id}`}
                className={`group grid grid-cols-[2.1rem_minmax(0,1fr)_1.1rem] gap-2 border-b border-[#7d571f]/30 text-left transition duration-200 hover:border-[#8a681f]/55 focus:outline-none focus:ring-2 focus:ring-[#7d571f]/35 ${mobile ? "min-h-11 pb-4" : "pb-[3%]"}`}
              >
                <span className={`font-mono text-[#6f4a19] ${mobile ? "text-sm" : "text-[clamp(0.58rem,0.72vw,0.72rem)]"}`}>
                  {String(firstChapterNumber + index).padStart(2, "0")}
                </span>
                <span>
                  <span className={`block break-words font-serif leading-tight text-[#211509] transition duration-200 group-hover:translate-x-1 group-hover:text-[#7c5215] group-hover:[text-shadow:0_0_12px_rgba(124,82,21,0.18)] motion-reduce:transform-none ${mobile ? "text-lg" : "text-[clamp(0.76rem,1.02vw,0.98rem)]"}`}>
                    {chapter.title}
                  </span>
                  <span className={`mt-1 block uppercase tracking-[0.13em] text-[#604316] ${mobile ? "text-xs" : "text-[clamp(0.55rem,0.72vw,0.68rem)]"}`}>
                    {getMemoryTypeLabel(chapter.type)}
                    {chapter.date ? ` / ${chapter.date}` : ""}
                  </span>
                  {chapter.content ? (
                    <span className={`mt-1 block break-words leading-snug ${mobile ? "text-sm text-[#33220f]" : "text-[clamp(0.56rem,0.76vw,0.7rem)] text-[#33220f]/75"}`}>
                      {trimArchiveText(chapter.content, 84)}
                    </span>
                  ) : null}
                </span>
                <span className={`pt-1 text-[#6f4a19] transition duration-200 group-hover:translate-x-1 group-hover:opacity-100 motion-reduce:transform-none ${mobile ? "opacity-100" : "opacity-0"}`}>
                  →
                </span>
              </Link>
            ))
          ) : (
            <div className={`bg-transparent leading-relaxed text-[#2c1b0b] ${mobile ? "mt-4 text-base" : "mt-[14%] text-[clamp(0.76rem,0.96vw,0.92rem)]"}`}>
              <p>This archive does not have public chapters yet.</p>
              {isOwner && isLivingArchive ? (
                <Link
                  href={`/archive/${archiveSlug}/add-memory`}
                  className="mt-4 inline-flex font-semibold text-[#6f4a19] underline decoration-[#6f4a19]/30 underline-offset-4"
                >
                  Add your first chapter
                </Link>
              ) : null}
            </div>
          )}
        </div>

        {pageCount > 1 ? (
          <div className={`flex items-center justify-center gap-3 border-t border-[#7d571f]/20 font-serif uppercase tracking-[0.14em] text-[#5d3f13] ${mobile ? "mt-4 pt-4 text-sm" : "mt-[5%] pt-[4%] text-[clamp(0.64rem,0.78vw,0.76rem)]"}`}>
            <button
              type="button"
              onClick={() => setTocPageIndex((value) => Math.max(0, value - 1))}
              disabled={tocPageIndex === 0}
              className={`${mobile ? "min-h-11 min-w-11" : "px-2"} transition hover:text-[#7c5215] disabled:opacity-35`}
              aria-label="Show previous table of contents page"
            >
              ‹
            </button>
            <span>{tocPageIndex + 1} / {pageCount}</span>
            <button
              type="button"
              onClick={() => setTocPageIndex((value) => Math.min(pageCount - 1, value + 1))}
              disabled={tocPageIndex >= pageCount - 1}
              className={`${mobile ? "min-h-11 min-w-11" : "px-2"} transition hover:text-[#7c5215] disabled:opacity-35`}
              aria-label="Show next table of contents page"
            >
              ›
            </button>
          </div>
        ) : null}
      </div>
    </PageWriting>
  );

  if (mobile) {
    return (
      <div className="grid min-w-0 gap-4">
        {leftPage}
        {rightPage}
      </div>
    );
  }

  return (
    <>
      <div className="absolute" style={getSceneZoneStyle(archiveSceneZones.leftBookPage)}>
        {leftPage}
      </div>
      <div className="absolute" style={getSceneZoneStyle(archiveSceneZones.rightBookPage)}>
        {rightPage}
      </div>
    </>
  );
}
