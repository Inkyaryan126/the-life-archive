"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAccountContext } from "@/lib/account";
import { createArchive } from "@/lib/archive-data";
import { isArchiveRelationshipToOwner } from "@/lib/archive-relationships";
import { validateProfilePhotoUrl } from "@/lib/safe-url";
import type { ArchiveVisibility } from "@/lib/types";

function readRequiredString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function readOptionalFile(formData: FormData, key: string) {
  const value = formData.get(key);
  return value instanceof File && value.size > 0 ? value : null;
}

function redirectWithError(message: string): never {
  redirect(`/create?error=${encodeURIComponent(message)}`);
}

export async function createArchiveAction(formData: FormData) {
  const enteredArchiveName = readRequiredString(formData, "archiveName");
  const personName = readRequiredString(formData, "personName");
  const bio = readRequiredString(formData, "bio");
  const profilePhotoUrl = readRequiredString(formData, "profilePhotoUrl");
  const profilePhotoFile = readOptionalFile(formData, "profilePhotoFile");
  const visibilityValue = readRequiredString(formData, "visibility");
  const archiveType = readRequiredString(formData, "archiveType");
  const relationshipToOwnerValue = readRequiredString(
    formData,
    "relationshipToOwner"
  );
  const visibility: ArchiveVisibility =
    visibilityValue === "public" ? "public" : "private";
  const memorialMode = archiveType === "memorial";
  const archiveName = enteredArchiveName || (memorialMode && personName ? `${personName} — In Memory` : "");
  const fail = (message: string): never => {
    if (memorialMode) {
      const params = new URLSearchParams({ archiveType: "memorial", relationshipToOwner: relationshipToOwnerValue, personName, error: message });
      redirect(`/create?${params.toString()}`);
    }
    return redirectWithError(message);
  };

  if (!archiveName) {
    fail("Archive name is required.");
  }

  if (!personName) {
    fail("Person name is required.");
  }

  if (!isArchiveRelationshipToOwner(relationshipToOwnerValue) || (memorialMode && relationshipToOwnerValue === "self")) {
    return fail("Please select who this archive is for.");
  }

  if (relationshipToOwnerValue === "self") {
    const account = await getAccountContext();
    const hasPersonalArchive = account.archives.some(
      (archive) => archive.relationshipToOwner === "self"
    );

    if (hasPersonalArchive) {
      fail(
        "Your personal archive already exists. Create another archive for a loved one instead."
      );
    }
  }

  const profilePhotoValidation = validateProfilePhotoUrl(profilePhotoUrl);

  if (!profilePhotoValidation.ok) {
    return fail(profilePhotoValidation.message);
  }

  let archive: Awaited<ReturnType<typeof createArchive>> | null = null;

  try {
    archive = await createArchive({
      archiveName,
      personName,
      bio,
      profilePhotoUrl: profilePhotoValidation.value,
      profilePhotoFile,
      visibility,
      memorialMode,
      relationshipToOwner: relationshipToOwnerValue
    });
  } catch (error) {
    fail(
      error instanceof Error
        ? error.message
        : "We couldn't create that archive. Please try again."
    );
  }

  if (!archive) {
    return fail("We couldn't create that archive. Please try again.");
  }

  revalidatePath("/");
  revalidatePath(`/archive/${archive.slug}`);
  redirect(`/archive/${archive.slug}?created=1`);
}
