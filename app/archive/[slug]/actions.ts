"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { checkRateLimit, extractClientIp } from "@/lib/rate-limit";
import {
  createPublicMemorialMemory,
  createMemory,
  getVisitorMessages,
  getMemoriesByArchiveSlug,
  deleteVisitorMessage,
  getArchiveBySlug,
  updateArchive,
  type ArchiveUpdateInput
} from "@/lib/archive-data";
import { getAccountContext } from "@/lib/account";
import { uploadArchiveCoverImage, validateImageUpload, resolveStorageImageUrl } from "@/lib/storage-media";
import { normalizeHeroCropValues } from "@/lib/archive-hero-image";

type UpdateArchiveDetailsResult =
  | { success: true; error?: never }
  | { success?: never; error: string };

function parseCropNumber(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }

  const parsed = typeof value === "number" ? value : parseFloat(String(value));

  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) {
    return fallback;
  }

  return parsed;
}

// Retire the visitor-message write route; old guestbook data is retained.
export async function postVisitorMessageAction(_slug: string, _formData: FormData): Promise<{ error: string; tribute?: import("@/lib/types").VisitorMessage }> {
  return { error: "Please use Share a Memory to add directly to this archive." };
}

export async function submitPublicMemoryAction(slug: string, formData: FormData): Promise<{ success: true; memoryId: string } | { error: string }> {
  const name = formData.get("name");
  const content = formData.get("memory");
  const candidate = formData.get("photo");
  const photo = candidate && typeof candidate === "object" && "size" in candidate && candidate.size > 0
    ? candidate as File : null;
  if (typeof name !== "string" || typeof content !== "string" || !name.trim() ||
      name.trim().length > 120 || content.trim().length > 4000 || (!content.trim() && !photo)) {
    return { error: "Enter your name and a written memory or add a photo." };
  }
  if (photo) {
    try {
      if (photo.size > 3 * 1024 * 1024) return { error: "Please choose a photo under 3 MB." };
      validateImageUpload(photo, "Memory photo");
    } catch {
      return { error: "Please choose a supported JPG, PNG, WebP, GIF, or AVIF photo." };
    }
  }
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(slug)) return { error: "Memorial not found." };
  try {
    const archive = await getArchiveBySlug(slug);
    if (!archive?.memorialMode || archive.visibility !== "public") {
      return { error: "This memorial is not open for public memories." };
    }
    if (process.env.USE_SUPABASE === "true") {
      const requestHeaders = await headers();
      const ip = extractClientIp(new Headers({
        "x-forwarded-for": requestHeaders.get("x-forwarded-for") || "",
        "x-real-ip": requestHeaders.get("x-real-ip") || ""
      }));
      const limit = await checkRateLimit({
        identifier: `public-memorial-memory:${ip}`, limit: 6, windowSeconds: 600, failClosed: true
      });
      if (!limit.allowed) return { error: "Please wait a few minutes before sharing another memory." };
    }
    const memory = await createPublicMemorialMemory({ archiveSlug: slug, name, content, photo });
    revalidatePath(`/archive/${slug}`);
    revalidatePath(`/archive/${slug}/memories`);
    revalidatePath(`/archive/${slug}/random`);
    return { success: true, memoryId: memory.id };
  } catch {
    return { error: "We couldn't save your memory. Please try again." };
  }
}

// Only an authenticated owner can add a written guestbook tribute to the archive's memory pool.
export async function approveVisitorMemoryAction(slug: string, messageId: string) {
  try {
    const account = await getAccountContext();
    if (!account.user || !account.archives.some((archive) => archive.slug === slug)) {
      return { error: "Only the archive owner can approve a tribute." };
    }
    const archive = await getArchiveBySlug(slug);
    if (!archive?.memorialMode) return { error: "This memorial could not be found." };
    const tribute = (await getVisitorMessages(slug)).find((item) => item.id === messageId);
    if (!tribute) return { error: "This tribute could not be found." };
    const alreadyApproved = async () => (await getMemoriesByArchiveSlug(slug))
      .some((memory) => memory.id === tribute.id && memory.tags.includes("guestbook-tribute"));
    if (!await alreadyApproved()) {
      try {
        const memory = await createMemory({
          sourceTributeId: tribute.id,
          archiveSlug: slug,
          title: `Remembered by ${tribute.name}`,
          type: "journal",
          content: tribute.message,
          date: tribute.createdAt.slice(0, 10),
          tags: ["guestbook-tribute"]
        });
        if (!memory) return { error: "This tribute could not be saved." };
      } catch (error) {
        // A concurrent/retried approval uses the same primary key, never a second copy.
        if (!await alreadyApproved()) throw error;
      }
    }
    revalidatePath(`/archive/${slug}`);
    revalidatePath(`/archive/${slug}/memories`);
    revalidatePath(`/archive/${slug}/random`);
    return { success: true };
  } catch {
    return { error: "The tribute could not be approved. Please try again." };
  }
}

export async function deleteVisitorMessageAction(slug: string, messageId: string) {
  const account = await getAccountContext();
  if (!account.user) {
    return { error: "Unauthorized" };
  }

  try {
    await deleteVisitorMessage(messageId);
    revalidatePath(`/archive/${slug}`);
    return { success: true };
  } catch (error: any) {
    return { error: error.message || "Failed to delete message." };
  }
}

export async function updateArchiveDetailsAction(
  slug: string,
  formData: FormData
): Promise<UpdateArchiveDetailsResult> {
  try {
    const account = await getAccountContext();
    if (!account.user) {
      return { error: "You must be signed in to edit this archive." };
    }

    const archive = await getArchiveBySlug(slug);
    if (!archive) {
      return { error: "Archive not found." };
    }

    const isOwner = account.archives.some((item) => item.slug === archive.slug);
    if (!isOwner) {
      return { error: "You do not have permission to edit this archive." };
    }

    const personName = formData.get("personName");
    const archiveName = formData.get("archiveName");
    const bio = formData.get("bio");
    const visibility = formData.get("visibility");

    if (
      typeof personName !== "string" ||
      typeof archiveName !== "string" ||
      typeof bio !== "string" ||
      !personName.trim() ||
      !archiveName.trim() ||
      !bio.trim()
    ) {
      return { error: "All fields are required." };
    }

    if (visibility !== "public" && visibility !== "private") {
      return { error: "Invalid visibility value." };
    }
    const normalizedVisibility = visibility as "public" | "private";

    const rawX = formData.get("heroImagePositionX");
    const rawY = formData.get("heroImagePositionY");
    const rawZoom = formData.get("heroImageZoom");

    const normalizedCrop = normalizeHeroCropValues({
      positionX: parseCropNumber(rawX, archive.heroImagePositionX ?? 50),
      positionY: parseCropNumber(rawY, archive.heroImagePositionY ?? 50),
      zoom: parseCropNumber(rawZoom, archive.heroImageZoom ?? 1.0)
    });

    const updates: ArchiveUpdateInput = {
      personName: personName.trim(),
      archiveName: archiveName.trim(),
      bio: bio.trim(),
      visibility: normalizedVisibility,
      heroImagePositionX: normalizedCrop.x,
      heroImagePositionY: normalizedCrop.y,
      heroImageZoom: normalizedCrop.zoom
    };

    const fileCandidate = formData.get("heroPhoto") || formData.get("profilePhoto");

    if (fileCandidate && typeof fileCandidate === "object" && "size" in fileCandidate) {
      const file = fileCandidate as File;
      if (file.size > 0) {
        validateImageUpload(file, "Hero photo");
        const storagePath = await uploadArchiveCoverImage(archive.id, file);
        const publicUrl = await resolveStorageImageUrl(storagePath);
        updates.profilePhotoUrl = publicUrl;
        updates.profilePhotoPath = storagePath;
      }
    }

    await updateArchive(slug, updates);
    revalidatePath(`/archive/${slug}`);
    revalidatePath(`/archive/${slug}/edit`);
    revalidatePath("/dashboard");
    revalidatePath("/");
    return { success: true };
  } catch (error: unknown) {
    console.error("Archive update failed:", {
      slug,
      message: error instanceof Error ? error.message : String(error)
    });

    return { error: "We couldn't save those changes right now. Please try again." };
  }
}
