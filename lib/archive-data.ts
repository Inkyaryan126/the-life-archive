import { mkdir, readFile, writeFile } from "fs/promises";
import { randomUUID } from "crypto";
import path from "path";
import { createClient } from "./supabase/server";
import {
  validateMemoryMediaUrl,
  validateProfilePhotoUrl
} from "./safe-url";
import {
  deleteStorageObject,
  resolveStorageImageUrl,
  uploadMemoryVoice,
  uploadMemoryVideo,
  validateAudioUpload,
  validateImageUpload,
  uploadArchiveCoverImage,
  uploadMemoryPhoto
} from "./storage-media";
import {
  normalizeArchiveRelationshipToOwner,
  isArchiveRelationshipToOwner
} from "./archive-relationships";
import {
  isLegacyInstructionAccessLevel,
  normalizeLegacyInstructionAccessLevel
} from "./legacy-instructions";
import {
  generateUniqueLegacyActivationCode
} from "./legacy-activation";
import type {
  ArchiveStore,
  ArchiveVisibility,
  ArchiveRelationshipToOwner,
  LifeArchive,
  LegacyInstruction,
  LegacyInstructionAccessLevel,
  Memory,
  MemoryType,
  VisitorMessage
} from "./types";

const storePath = path.join(process.cwd(), "data", "life-archive.json");
const useSupabase = process.env.USE_SUPABASE === "true";
const requiresSupabase =
  process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);

if (requiresSupabase && !useSupabase) {
  throw new Error(
    "Production configuration error: USE_SUPABASE must be true. Local JSON storage is disabled in production and on Vercel."
  );
}

export const memoryTypes: MemoryType[] = [
  "song",
  "journal",
  "photo",
  "video",
  "voice",
  "lesson"
];

const defaultProfilePhotoUrl =
  "https://images.unsplash.com/photo-1519682337058-a94d519337bc?auto=format&fit=crop&w=900&q=80";

const archiveSeedIds = {
  dustinSigley: "f7d2eb3c-2c6c-4c11-b7f2-90c2d6c1c5be"
} as const;

function getSafeProfilePhotoUrl(value?: string | null) {
  const validation = validateProfilePhotoUrl(value || "");
  return validation.ok && validation.value
    ? validation.value
    : defaultProfilePhotoUrl;
}

function getSafeMemoryMediaUrl(value?: string | null) {
  const validation = validateMemoryMediaUrl(value || "");
  return validation.ok && validation.value ? validation.value : undefined;
}

type ArchiveRow = {
  id: string;
  slug: string;
  archive_name: string;
  person_name: string;
  bio: string;
  profile_photo_url: string | null;
  profile_photo_path: string | null;
  visibility: ArchiveVisibility;
  memorial_mode: boolean;
  legacy_activation_code: string | null;
  legacy_code_used_at: string | null;
  legacy_activated_by: string | null;
  memorial_activated_at: string | null;
  memorial_activated_by: string | null;
  relationship_to_owner: ArchiveRelationshipToOwner;
  hero_image_position_x?: number | null;
  hero_image_position_y?: number | null;
  hero_image_zoom?: number | null;
  created_at: string;
};

type MemoryRow = {
  id: string;
  archive_id: string;
  title: string;
  type: MemoryType;
  content: string;
  media_url: string | null;
  photo_path: string | null;
  memory_date: string;
  tags: string[];
  created_by?: string | null;
};

type VoiceUploadDiagnosticStage =
  | "validation"
  | "memory_row_create"
  | "storage_upload"
  | "memory_path_update"
  | "cleanup";

type MemoryDeleteDiagnosticStage =
  | "ownership_check"
  | "memory_lookup"
  | "memory_row_delete"
  | "storage_cleanup";

function getSafeFileExtension(file?: File | null) {
  const filenameExtension = file?.name?.split(".").pop()?.toLowerCase();

  if (filenameExtension && filenameExtension !== file?.name?.toLowerCase()) {
    return filenameExtension.slice(0, 12);
  }

  const mimeExtension = file?.type?.split("/").pop()?.split(";")[0]?.toLowerCase();
  return mimeExtension ? mimeExtension.slice(0, 12) : null;
}

function sanitizeDiagnosticMessage(value: unknown) {
  const record = typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
  const rawMessage =
    value instanceof Error
      ? value.message
      : typeof record.message === "string"
        ? record.message
        : typeof value === "string"
          ? value
          : "Unknown error";

  return rawMessage
    .replace(/https?:\/\/\S+/g, "[url]")
    .replace(/[A-Za-z0-9+/=_-]{48,}/g, "[redacted]")
    .slice(0, 300);
}

function getErrorDiagnosticFields(error: unknown) {
  const record = typeof error === "object" && error !== null ? error as Record<string, unknown> : {};
  const code = typeof record.code === "string" || typeof record.code === "number" ? record.code : undefined;
  const status = typeof record.status === "string" || typeof record.status === "number" ? record.status : undefined;
  const statusCode = typeof record.statusCode === "string" || typeof record.statusCode === "number" ? record.statusCode : undefined;
  const details = typeof record.details === "string" ? sanitizeDiagnosticMessage(record.details) : undefined;
  const hint = typeof record.hint === "string" ? sanitizeDiagnosticMessage(record.hint) : undefined;

  return {
    errorName: error instanceof Error ? error.name : typeof error,
    errorMessage: sanitizeDiagnosticMessage(error),
    ...(code !== undefined ? { code } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(statusCode !== undefined ? { statusCode } : {}),
    ...(details ? { details } : {}),
    ...(hint ? { hint } : {})
  };
}

function logArchiveVoiceUploadFailure(input: {
  archiveId?: string | null;
  archiveSlug: string;
  error: unknown;
  file?: File | null;
  memoryId?: string | null;
  stage: VoiceUploadDiagnosticStage;
}) {
  console.error({
    event: "archive_voice_upload_failed",
    stage: input.stage,
    archiveSlug: input.archiveSlug,
    ...(input.archiveId ? { archiveId: input.archiveId } : {}),
    ...(input.memoryId ? { memoryId: input.memoryId } : {}),
    mimeType: input.file?.type || null,
    fileSize: input.file?.size ?? null,
    fileExtension: getSafeFileExtension(input.file),
    ...getErrorDiagnosticFields(input.error)
  });
}

function logMemoryDeleteFailure(input: {
  archiveId?: string | null;
  archiveSlug: string;
  error: unknown;
  hasPhotoPath?: boolean;
  memoryId?: string | null;
  stage: MemoryDeleteDiagnosticStage;
}) {
  console.error({
    event: "archive_memory_delete_failed",
    stage: input.stage,
    archiveSlug: input.archiveSlug,
    ...(input.archiveId ? { archiveId: input.archiveId } : {}),
    ...(input.memoryId ? { memoryId: input.memoryId } : {}),
    hasPhotoPath: input.hasPhotoPath ?? null,
    ...getErrorDiagnosticFields(input.error)
  });
}

function mapArchiveRow(row: ArchiveRow): LifeArchive {
  return {
    id: row.id,
    slug: row.slug,
    archiveName: row.archive_name,
    personName: row.person_name,
    bio: row.bio,
    profilePhotoUrl: getSafeProfilePhotoUrl(row.profile_photo_url),
    profilePhotoPath: row.profile_photo_path,
    visibility: row.visibility as ArchiveVisibility,
    memorialMode: row.memorial_mode,
    relationshipToOwner: normalizeArchiveRelationshipToOwner(
      row.relationship_to_owner
    ),
    heroImagePositionX: typeof row.hero_image_position_x === "number" && !Number.isNaN(row.hero_image_position_x) ? row.hero_image_position_x : 50,
    heroImagePositionY: typeof row.hero_image_position_y === "number" && !Number.isNaN(row.hero_image_position_y) ? row.hero_image_position_y : 50,
    heroImageZoom: typeof row.hero_image_zoom === "number" && !Number.isNaN(row.hero_image_zoom) ? row.hero_image_zoom : 1.0,
    createdAt: row.created_at.slice(0, 10)
  };
}

async function mapArchiveRowWithResolvedPhoto(row: ArchiveRow) {
  const archive = mapArchiveRow(row);
  return {
    ...archive,
    profilePhotoUrl: await resolveStorageImageUrl(
      row.profile_photo_path,
      archive.profilePhotoUrl
    )
  };
}

function stripPrivateArchiveFields(archive: LifeArchive): LifeArchive {
  const {
    legacyActivationCode: _legacyActivationCode,
    legacyCodeUsedAt: _legacyCodeUsedAt,
    legacyActivatedBy: _legacyActivatedBy,
    memorialActivatedAt: _memorialActivatedAt,
    memorialActivatedBy: _memorialActivatedBy,
    ...publicArchive
  } = archive;

  return publicArchive;
}

async function mapMemoryRowWithResolvedMedia(
  row: MemoryRow,
  archiveSlug: string
) {
  return {
    id: row.id,
    archiveSlug,
    title: row.title,
    type: row.type as MemoryType,
    content: row.content,
    mediaUrl: await resolveStorageImageUrl(
      row.photo_path,
      getSafeMemoryMediaUrl(row.media_url)
    ),
    photoPath: row.photo_path,
    date: row.memory_date,
    tags: row.tags,
    createdBy: row.created_by ?? null
  };
}

const seedArchives: LifeArchive[] = [
  {
    id: archiveSeedIds.dustinSigley,
    slug: "dustin-sigley-2",
    archiveName: "Dustin Sigley's Life Archive",
    personName: "Dustin Sigley",
    bio: "Dustin Sigley is the founder of The Life Archive, built from the belief that a person deserves to leave behind more than a name, a date, and a few scattered memories. His archive preserves the ideas, lessons, music, and moments that shaped the beginning of the project.",
    profilePhotoUrl: "/images/dustin-sigley.png",
    visibility: "public",
    memorialMode: false,
    legacyActivationCode: null,
    legacyCodeUsedAt: null,
    legacyActivatedBy: null,
    memorialActivatedAt: null,
    relationshipToOwner: "self",
    createdAt: "2026-06-20"
  }
];

const seedMemories: Memory[] = [
  {
    id: "dustin-001",
    archiveSlug: "dustin-sigley-2",
    title: "The first version",
    type: "journal",
    content:
      "The Life Archive started with a simple belief: people should not need a perfect biography to preserve what mattered. A few memories, lessons, songs, and notes can become a doorway back into a life.",
    date: "2026-06-20",
    tags: ["founder", "journal", "beginning"]
  },
  {
    id: "dustin-002",
    archiveSlug: "dustin-sigley-2",
    title: "Preserve stories before they disappear",
    type: "lesson",
    content:
      "Do not wait for the perfect time to ask for the story. Save the voice note, write the sentence down, collect the photo, and keep the detail while it is still close.",
    date: "2026-06-20",
    tags: ["lesson", "stories", "legacy"]
  },
  {
    id: "dustin-003",
    archiveSlug: "dustin-sigley-2",
    title: "A song for the first scan",
    type: "song",
    content:
      "A song connected to the earliest days of The Life Archive and the belief that music can bring a moment back.",
    mediaUrl: "https://open.spotify.com/",
    date: "2026-06-20",
    tags: ["song", "beginning"]
  }
];

const seedStore: ArchiveStore = {
  archives: seedArchives,
  memories: seedMemories,
  legacyInstructions: []
};

type CreateArchiveInput = {
  archiveName: string;
  personName: string;
  bio: string;
  profilePhotoUrl?: string;
  profilePhotoFile?: File | null;
  visibility: ArchiveVisibility;
  memorialMode: boolean;
  relationshipToOwner: ArchiveRelationshipToOwner;
};

type CreateMemoryInput = {
  // Internal-only deterministic ID for promoting a visitor tribute.
  sourceTributeId?: string;
  archiveSlug: string;
  title: string;
  type: MemoryType;
  content: string;
  mediaUrl?: string;
  mediaFile?: File | null;
  date?: string;
  tags: string[];
};

type SaveLegacyInstructionInput = {
  archiveSlug: string;
  body: string;
  accessLevel: LegacyInstructionAccessLevel;
};

async function ensureStore() {
  await mkdir(path.dirname(storePath), { recursive: true });

  try {
    await readFile(storePath, "utf8");
  } catch (error) {
    const nodeError = error as NodeJS.ErrnoException;

    if (nodeError.code === "ENOENT") {
      await writeStore(seedStore);
      return;
    }

    throw error;
  }
}

async function readStore(): Promise<ArchiveStore> {
  await ensureStore();
  const raw = await readFile(storePath, "utf8");
  const store = JSON.parse(raw) as ArchiveStore;
  const seededStore = mergeSeedData(store);

  if (seededStore.changed) {
    await writeStore(seededStore.store);
  }

  return seededStore.store;
}

async function writeStore(store: ArchiveStore) {
  await mkdir(path.dirname(storePath), { recursive: true });
  await writeFile(storePath, `${JSON.stringify(store, null, 2)}\n`, "utf8");
}

function slugify(value: string) {
  const slug = value
    .toLowerCase()
    .trim()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return slug || "archive";
}

function uniqueSlug(baseSlug: string, existingArchives: Array<{ slug: string }>) {
  const existing = new Set(existingArchives.map((archive) => archive.slug));

  if (!existing.has(baseSlug)) {
    return baseSlug;
  }

  let counter = 2;
  let nextSlug = `${baseSlug}-${counter}`;

  while (existing.has(nextSlug)) {
    counter += 1;
    nextSlug = `${baseSlug}-${counter}`;
  }

  return nextSlug;
}

function mergeSeedData(store: ArchiveStore) {
  let changed = false;
  const archiveSlugs = new Set(store.archives.map((archive) => archive.slug));
  const memoryIds = new Set(store.memories.map((memory) => memory.id));

  if (!Array.isArray(store.legacyInstructions)) {
    store.legacyInstructions = [];
    changed = true;
  }

  const legacyInstructionSlugs = new Set(
    store.legacyInstructions.map((instruction) => instruction.archiveSlug)
  );

  for (const archive of store.archives) {
    if (!archive.id) {
      archive.id = randomUUID();
      changed = true;
    }
  }

  for (const archive of seedArchives) {
    if (!archiveSlugs.has(archive.slug)) {
      store.archives.push(archive);
      changed = true;
    }
  }

  for (const memory of seedMemories) {
    if (!memoryIds.has(memory.id)) {
      store.memories.push(memory);
      changed = true;
    }
  }

  return { store, changed };
}

export function isMemoryType(value: string): value is MemoryType {
  return memoryTypes.includes(value as MemoryType);
}

export async function getFeaturedArchives() {
  if (useSupabase) {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("archives")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) throw error;

    return Promise.all(
      data.map((row: ArchiveRow) => mapArchiveRowWithResolvedPhoto(row))
    );
  }

  const store = await readStore();
  return Promise.all(
    store.archives.map(async (archive) =>
      stripPrivateArchiveFields({
        ...archive,
        profilePhotoUrl: await resolveStorageImageUrl(
          archive.profilePhotoPath,
          getSafeProfilePhotoUrl(archive.profilePhotoUrl)
        ),
        relationshipToOwner: normalizeArchiveRelationshipToOwner(
          archive.relationshipToOwner
        )
      })
    )
  );
}

export async function getArchiveBySlug(slug: string) {
  if (useSupabase) {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("archives")
      .select("*")
      .eq("slug", slug)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    return mapArchiveRowWithResolvedPhoto(data as ArchiveRow);
  }

  const store = await readStore();
  const archive = store.archives.find((item) => item.slug === slug);
  return archive
    ? stripPrivateArchiveFields({
        ...archive,
        profilePhotoUrl: await resolveStorageImageUrl(
          archive.profilePhotoPath,
          getSafeProfilePhotoUrl(archive.profilePhotoUrl)
        ),
        relationshipToOwner: normalizeArchiveRelationshipToOwner(
          archive.relationshipToOwner
        )
      })
    : null;
}

export async function getMemoriesByArchiveSlug(slug: string) {
  if (useSupabase) {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("memories")
      .select("*, archives!inner(slug)")
      .eq("archives.slug", slug)
      .order("memory_date", { ascending: false });

    if (error) throw error;

    return Promise.all(
      data.map(async (row: MemoryRow) =>
        mapMemoryRowWithResolvedMedia(row, slug)
      )
    );
  }

  const store = await readStore();

  return Promise.all(
    store.memories
      .filter((memory) => memory.archiveSlug === slug)
      .sort((a, b) => b.date.localeCompare(a.date))
      .map(async (memory) => ({
        ...memory,
        mediaUrl: await resolveStorageImageUrl(
          memory.photoPath,
          getSafeMemoryMediaUrl(memory.mediaUrl)
        )
      }))
  );
}

export async function getRandomMemory(slug: string, excludeMemoryId?: string) {
  const archiveMemories = await getMemoriesByArchiveSlug(slug);

  if (archiveMemories.length === 0) {
    return null;
  }

  const availableMemories =
    excludeMemoryId && archiveMemories.length > 1
      ? archiveMemories.filter((memory) => memory.id !== excludeMemoryId)
      : archiveMemories;
  const index = Math.floor(Math.random() * availableMemories.length);
  return availableMemories[index];
}

function mapLegacyInstruction(
  instruction: LegacyInstruction,
  overrides?: Partial<LegacyInstruction>
) {
  return {
    ...instruction,
    ...overrides,
    accessLevel: normalizeLegacyInstructionAccessLevel(
      overrides?.accessLevel ?? instruction.accessLevel
    )
  };
}

export async function getLegacyInstructionByArchiveSlug(slug: string, isOwner?: boolean) {
  if (useSupabase) {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc(
      "get_legacy_instruction_by_archive_slug",
      {
        target_slug: slug
      }
    );

    if (error) throw error;

    const row = Array.isArray(data) ? data[0] : data;

    if (!row) {
      return null;
    }

    return mapLegacyInstruction({
      archiveSlug: row.archive_slug,
      archiveName: row.archive_name,
      personName: row.person_name,
      body: row.body,
      accessLevel: normalizeLegacyInstructionAccessLevel(row.access_level),
      releasedAt: row.released_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    });
  }

  const store = await readStore();
  const instruction = store.legacyInstructions.find(
    (item) => item.archiveSlug === slug
  );

  if (!instruction) {
    return null;
  }

  const archive = store.archives.find((item) => item.slug === slug);

  if (!archive) {
    return null;
  }

  if (instruction.accessLevel !== "released" && !isOwner) {
    return null;
  }

  return mapLegacyInstruction(instruction, {
    archiveName: archive.archiveName,
    personName: archive.personName
  });
}

export async function saveLegacyInstruction(
  input: SaveLegacyInstructionInput
) {
  if (!isLegacyInstructionAccessLevel(input.accessLevel)) {
    throw new Error("Invalid legacy instruction access level.");
  }

  const trimmedBody = input.body.trim();

  if (!trimmedBody) {
    throw new Error("Legacy instructions cannot be empty.");
  }

  if (useSupabase) {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError
    } = await supabase.auth.getUser();

    if (userError || !user) {
      throw new Error("Authentication required to save legacy instructions");
    }

    const { data: archive, error: archiveError } = await supabase
      .from("archives")
      .select("id, slug, archive_name, person_name, owner_id")
      .eq("slug", input.archiveSlug)
      .maybeSingle();

    if (archiveError || !archive) {
      throw new Error("Archive not found");
    }

    if (archive.owner_id !== user.id) {
      throw new Error("You do not have permission to edit these instructions.");
    }

    const releasedAt =
      input.accessLevel === "released"
        ? new Date().toISOString()
        : null;

    const { data: existing } = await supabase
      .from("legacy_instructions")
      .select("id")
      .eq("archive_id", archive.id)
      .maybeSingle();

    const payload = {
      archive_id: archive.id,
      body: trimmedBody,
      access_level: input.accessLevel,
      released_at: releasedAt,
      created_by: user.id
    };

    const result = existing
      ? await supabase
          .from("legacy_instructions")
          .update(payload)
          .eq("id", existing.id)
          .select("body, access_level, released_at, created_at, updated_at")
          .single()
      : await supabase
          .from("legacy_instructions")
          .insert(payload)
          .select("body, access_level, released_at, created_at, updated_at")
          .single();

    if (result.error) {
      throw result.error;
    }

    return mapLegacyInstruction({
      archiveSlug: archive.slug,
      archiveName: archive.archive_name,
      personName: archive.person_name,
      body: result.data.body,
      accessLevel: normalizeLegacyInstructionAccessLevel(
        result.data.access_level
      ),
      releasedAt: result.data.released_at,
      createdAt: result.data.created_at,
      updatedAt: result.data.updated_at
    });
  }

  const store = await readStore();
  const archive = store.archives.find(
    (item) => item.slug === input.archiveSlug
  );

  if (!archive) {
    throw new Error("Archive not found");
  }

  const releasedAt =
    input.accessLevel === "released"
      ? new Date().toISOString()
      : null;
  const existingIndex = store.legacyInstructions.findIndex(
    (item) => item.archiveSlug === input.archiveSlug
  );
  const now = new Date().toISOString();
  const nextInstruction: LegacyInstruction = {
    archiveSlug: archive.slug,
    archiveName: archive.archiveName,
    personName: archive.personName,
    body: trimmedBody,
    accessLevel: input.accessLevel,
    releasedAt,
    createdAt:
      existingIndex >= 0
        ? store.legacyInstructions[existingIndex].createdAt
        : now,
    updatedAt: now
  };

  if (existingIndex >= 0) {
    store.legacyInstructions[existingIndex] = nextInstruction;
  } else {
    store.legacyInstructions.unshift(nextInstruction);
  }

  await writeStore(store);
  return nextInstruction;
}

export async function createArchive(input: CreateArchiveInput) {
  const profilePhotoValidation = validateProfilePhotoUrl(
    input.profilePhotoUrl || ""
  );

  if (!profilePhotoValidation.ok) {
    throw new Error(profilePhotoValidation.message);
  }

  if (input.profilePhotoFile && !useSupabase) {
    throw new Error(
      "Photo uploads are not available until Supabase Storage is configured. Paste a photo link instead."
    );
  }

  if (input.profilePhotoFile) {
    validateImageUpload(input.profilePhotoFile, "Profile photo");
  }

  const profilePhotoUrl =
    profilePhotoValidation.value || defaultProfilePhotoUrl;
  const relationshipToOwner = isArchiveRelationshipToOwner(
    input.relationshipToOwner
  )
    ? input.relationshipToOwner
    : "other";

  if (useSupabase) {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      throw new Error("Authentication required to create an archive");
    }

    const { data: existingArchives } = await supabase
      .from("archives")
      .select("slug");

    const slug = uniqueSlug(
      slugify(input.personName),
      (existingArchives || []).map((a: any) => ({ slug: a.slug }))
    );
    const legacyActivationCode = input.memorialMode
      ? null
      : await generateUniqueLegacyActivationCode();

    const { data, error } = await supabase
      .from("archives")
      .insert({
        slug,
        archive_name: input.archiveName,
        person_name: input.personName,
        bio: input.bio,
        profile_photo_url: profilePhotoUrl,
        profile_photo_path: null,
        visibility: input.visibility,
        memorial_mode: input.memorialMode,
        legacy_activation_code: legacyActivationCode,
        relationship_to_owner: relationshipToOwner,
        is_demo: false,
        owner_id: user.id
      })
      .select()
      .single();

    if (error || !data) throw error || new Error("Archive could not be created.");

    let archiveRow = data as ArchiveRow;
    let profilePhotoPath: string | null = null;

    if (input.profilePhotoFile) {
      try {
        profilePhotoPath = await uploadArchiveCoverImage(
          archiveRow.id,
          input.profilePhotoFile
        );

        const { data: updatedArchive, error: updateError } = await supabase
          .from("archives")
          .update({ profile_photo_path: profilePhotoPath })
          .eq("id", archiveRow.id)
          .select()
          .single();

        if (updateError || !updatedArchive) {
          await supabase.from("archives").delete().eq("id", archiveRow.id);
          throw updateError || new Error("Archive could not be created.");
        }

        archiveRow = updatedArchive as ArchiveRow;
      } catch {
        if (profilePhotoPath) {
          await deleteStorageObject(profilePhotoPath);
        }
        await supabase.from("archives").delete().eq("id", archiveRow.id);
        throw new Error("We couldn't save the profile photo. Please try again.");
      }
    }

    return {
      ...mapArchiveRow(archiveRow),
      profilePhotoUrl: await resolveStorageImageUrl(
        archiveRow.profile_photo_path,
        getSafeProfilePhotoUrl(archiveRow.profile_photo_url)
      )
    };
  }

  const store = await readStore();
  const slug = uniqueSlug(
    slugify(input.personName),
    store.archives.map((a) => ({ slug: a.slug }))
  );
  const now = new Date().toISOString().slice(0, 10);
  const legacyActivationCode = input.memorialMode
    ? null
    : await generateUniqueLegacyActivationCode(
        new Set(
          store.archives
            .map((archive) => archive.legacyActivationCode)
            .filter((code): code is string => Boolean(code))
        )
      );

  const archive: LifeArchive = {
    id: randomUUID(),
    slug,
    archiveName: input.archiveName,
    personName: input.personName,
    bio: input.bio,
    profilePhotoUrl,
    profilePhotoPath: null,
    visibility: input.visibility,
    memorialMode: input.memorialMode,
    legacyActivationCode,
    legacyCodeUsedAt: null,
    legacyActivatedBy: null,
    memorialActivatedAt: null,
    relationshipToOwner,
    createdAt: now
  };

  store.archives.unshift(archive);
  await writeStore(store);

  return archive;
}

export async function createMemory(input: CreateMemoryInput) {
  const mediaUrlValidation = validateMemoryMediaUrl(input.mediaUrl || "");

  if (!mediaUrlValidation.ok) {
    throw new Error(mediaUrlValidation.message);
  }

  if (input.mediaFile && !useSupabase) {
    throw new Error(
      "Photo uploads are not available until Supabase Storage is configured. Paste a photo link instead."
    );
  }

  if (input.mediaFile && input.type === "photo") {
    validateImageUpload(input.mediaFile, "Photo memory");
  }

  if (input.mediaFile && input.type === "voice") {
    try {
      validateAudioUpload(input.mediaFile, "Voice memory");
    } catch (error) {
      logArchiveVoiceUploadFailure({
        archiveSlug: input.archiveSlug,
        error,
        file: input.mediaFile,
        stage: "validation"
      });
      throw error;
    }
  }

  if (input.mediaFile && input.type !== "photo" && input.type !== "voice") {
    throw new Error("Only photo or voice memories can use file uploads.");
  }

  const mediaUrl = mediaUrlValidation.value;

  if (useSupabase) {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      throw new Error("Authentication required to create a memory");
    }

    const { data: archive, error: archiveError } = await supabase
      .from("archives")
      .select("id")
      .eq("slug", input.archiveSlug)
      .single();

    if (archiveError || !archive) {
      return null;
    }

    const memoryDate = input.date || new Date().toISOString().slice(0, 10);
    const createdAt = new Date().toISOString();
    let memoryRow: MemoryRow;

    if (input.mediaFile) {
      const memoryId = randomUUID();
      let filePath: string | null = null;
      let uploadStage: VoiceUploadDiagnosticStage = "storage_upload";

      try {
        if (input.type === "photo") {
          filePath = await uploadMemoryPhoto(
            archive.id,
            memoryId,
            input.mediaFile
          );
        } else if (input.type === "voice") {
          filePath = await uploadMemoryVoice(
            archive.id,
            memoryId,
            input.mediaFile
          );
        } else if (input.type === "video") {
          filePath = await uploadMemoryVideo(
            archive.id,
            memoryId,
            input.mediaFile
          );
        }

        uploadStage = "memory_row_create";

        const { data: mediaMemory, error: createError } = await supabase
          .from("memories")
          .insert({
            id: memoryId,
            archive_id: archive.id,
            title: input.title,
            type: input.type,
            content: input.content,
            media_url: input.type === "voice" ? null : mediaUrl || null,
            photo_path: filePath,
            memory_date: memoryDate,
            tags: input.tags,
            created_at: createdAt,
            created_by: user.id
          })
          .select()
          .single();

        if (createError || !mediaMemory) {
          throw createError || new Error("Memory could not be created.");
        }

        memoryRow = mediaMemory as MemoryRow;
      } catch (error) {
        if (input.type === "voice") {
          logArchiveVoiceUploadFailure({
            archiveId: archive.id,
            archiveSlug: input.archiveSlug,
            error,
            file: input.mediaFile,
            memoryId,
            stage: uploadStage
          });
        }

        if (filePath) {
          const storageCleanupSucceeded = await deleteStorageObject(filePath);

          if (!storageCleanupSucceeded && input.type === "voice") {
            logArchiveVoiceUploadFailure({
              archiveId: archive.id,
              archiveSlug: input.archiveSlug,
              error: new Error("Uploaded storage object cleanup failed."),
              file: input.mediaFile,
              memoryId,
              stage: "cleanup"
            });
          }
        }

        throw new Error(
          input.type === "voice"
            ? "We couldn't save that voice file. Please try again."
            : "We couldn't save that photo. Please try again."
        );
      }
    } else {
      const { data, error } = await supabase
        .from("memories")
        .insert({
          ...(input.sourceTributeId ? { id: input.sourceTributeId } : {}),
          archive_id: archive.id,
          title: input.title,
          type: input.type,
          content: input.content,
          media_url: mediaUrl || null,
          photo_path: null,
          memory_date: memoryDate,
          tags: input.tags,
          created_at: createdAt,
          created_by: user.id
        })
        .select()
        .single();

      if (error || !data) {
        const createError = error || new Error("Memory could not be created.");

        if (input.type === "voice") {
          logArchiveVoiceUploadFailure({
            archiveId: archive.id,
            archiveSlug: input.archiveSlug,
            error: createError,
            file: input.mediaFile,
            stage: "memory_row_create"
          });
        }

        throw createError;
      }

      memoryRow = data as MemoryRow;
    }

    return {
      id: memoryRow.id,
      archiveSlug: input.archiveSlug,
      title: memoryRow.title,
      type: memoryRow.type as MemoryType,
      content: memoryRow.content,
      mediaUrl: await resolveStorageImageUrl(
        memoryRow.photo_path,
        getSafeMemoryMediaUrl(memoryRow.media_url)
      ),
      photoPath: memoryRow.photo_path,
      date: memoryRow.memory_date,
      tags: memoryRow.tags
    };
  }

  const store = await readStore();
  const archiveExists = store.archives.some(
    (archive) => archive.slug === input.archiveSlug
  );

  if (!archiveExists) {
    return null;
  }

  if (input.sourceTributeId) {
    const existing = store.memories.find((item) => item.id === input.sourceTributeId && item.archiveSlug === input.archiveSlug);
    if (existing) return existing;
  }

  const memory: Memory = {
    id: input.sourceTributeId || randomUUID(),
    archiveSlug: input.archiveSlug,
    title: input.title,
    type: input.type,
    content: input.content,
    mediaUrl: mediaUrl || undefined,
    photoPath: null,
    date: input.date || new Date().toISOString().slice(0, 10),
    tags: input.tags
  };

  store.memories.unshift(memory);
  await writeStore(store);

  return memory;
}

export async function deleteMemoryForOwner(input: {
  archiveSlug: string;
  memoryId: string;
}) {
  if (useSupabase) {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError
    } = await supabase.auth.getUser();

    if (userError || !user) {
      logMemoryDeleteFailure({
        archiveSlug: input.archiveSlug,
        error: userError || new Error("Authentication required."),
        memoryId: input.memoryId,
        stage: "ownership_check"
      });
      throw new Error("You do not have permission to delete this memory.");
    }

    const { data: archive, error: archiveError } = await supabase
      .from("archives")
      .select("id, slug, owner_id, profile_photo_path")
      .eq("slug", input.archiveSlug)
      .maybeSingle();

    if (archiveError || !archive) {
      logMemoryDeleteFailure({
        archiveSlug: input.archiveSlug,
        error: archiveError || new Error("Archive not found."),
        memoryId: input.memoryId,
        stage: "ownership_check"
      });
      throw new Error("We could not delete this memory.");
    }

    if (archive.owner_id !== user.id) {
      logMemoryDeleteFailure({
        archiveId: archive.id,
        archiveSlug: input.archiveSlug,
        error: new Error("Signed-in user is not the archive owner."),
        memoryId: input.memoryId,
        stage: "ownership_check"
      });
      throw new Error("You do not have permission to delete this memory.");
    }

    const { data: memory, error: memoryError } = await supabase
      .from("memories")
      .select("id, archive_id, photo_path")
      .eq("id", input.memoryId)
      .eq("archive_id", archive.id)
      .maybeSingle();

    if (memoryError || !memory) {
      logMemoryDeleteFailure({
        archiveId: archive.id,
        archiveSlug: input.archiveSlug,
        error: memoryError || new Error("Memory not found."),
        memoryId: input.memoryId,
        stage: "memory_lookup"
      });
      throw new Error("We could not delete this memory.");
    }

    const hasPhotoPath = Boolean(memory.photo_path);
    const { data: deletedMemory, error: deleteError } = await supabase
      .from("memories")
      .delete()
      .eq("id", memory.id)
      .eq("archive_id", archive.id)
      .select("id")
      .maybeSingle();

    if (deleteError || !deletedMemory) {
      logMemoryDeleteFailure({
        archiveId: archive.id,
        archiveSlug: input.archiveSlug,
        error: deleteError || new Error("Memory row was not deleted."),
        hasPhotoPath,
        memoryId: input.memoryId,
        stage: "memory_row_delete"
      });
      throw new Error("We could not delete this memory.");
    }

    if (memory.photo_path && memory.photo_path !== archive.profile_photo_path) {
      const storageCleanupSucceeded = await deleteStorageObject(
        memory.photo_path
      );

      if (!storageCleanupSucceeded) {
        logMemoryDeleteFailure({
          archiveId: archive.id,
          archiveSlug: input.archiveSlug,
          error: new Error("Memory storage object cleanup failed."),
          hasPhotoPath,
          memoryId: input.memoryId,
          stage: "storage_cleanup"
        });
      }
    }

    return;
  }

  const store = await readStore();
  const archiveExists = store.archives.some(
    (archive) => archive.slug === input.archiveSlug
  );

  if (!archiveExists) {
    throw new Error("We could not delete this memory.");
  }

  const nextMemories = store.memories.filter(
    (memory) =>
      memory.archiveSlug !== input.archiveSlug || memory.id !== input.memoryId
  );

  if (nextMemories.length === store.memories.length) {
    throw new Error("We could not delete this memory.");
  }

  await writeStore({
    ...store,
    memories: nextMemories
  });
}

export async function getVisitorMessages(archiveSlug: string): Promise<VisitorMessage[]> {
  if (useSupabase) {
    const supabase = await createClient();
    const { data: archive } = await supabase
      .from("archives")
      .select("id")
      .eq("slug", archiveSlug)
      .maybeSingle();

    if (!archive) return [];

    const { data, error } = await supabase
      .from("visitor_messages")
      .select("*")
      .eq("archive_id", (archive as any).id)
      .order("created_at", { ascending: false });

    if (error) throw error;

    return (data || []).map((row: any) => ({
      id: row.id,
      archiveSlug,
      name: row.visitor_name,
      message: row.message,
      createdAt: row.created_at
    }));
  }

  const store = await readStore();
  if (!store.visitorMessages) {
    store.visitorMessages = [];
  }
  return store.visitorMessages.filter((m) => m.archiveSlug === archiveSlug);
}


// Public memorial contributions are real memories, not guestbook entries.
// Only this server-side operation can create an anonymous memorial memory.
export async function createPublicMemorialMemory(input: {
  archiveSlug: string;
  name: string;
  content: string;
  photo?: File | null;
}): Promise<Memory> {
  const name = input.name.trim();
  const content = input.content.trim();
  const photo = input.photo && input.photo.size > 0 ? input.photo : null;
  if (!name || name.length > 120 || content.length > 4000 || (!content && !photo)) {
    throw new Error("Provide your name and a written memory or photo.");
  }
  if (photo) {
    if (photo.size > 3 * 1024 * 1024) throw new Error("Please choose a photo under 3 MB.");
    validateImageUpload(photo, "Memory photo");
  }

  const title = `Remembered by ${name}`;
  const id = randomUUID();
  const date = new Date().toISOString().slice(0, 10);
  const tags = ["visitor-memory"];
  if (useSupabase) {
    const { createAdminClient } = require("./supabase/admin");
    const admin = createAdminClient();
    // Never trust an archive ID, visibility, memory type or author from the visitor.
    const { data: archive, error: archiveError } = await admin.from("archives")
      .select("id").eq("slug", input.archiveSlug)
      .eq("visibility", "public").eq("memorial_mode", true).eq("is_demo", false).maybeSingle();
    if (archiveError || !archive) throw new Error("This memorial is not open for public memories.");
    let photoPath: string | null = null;
    try {
      if (photo) photoPath = await uploadMemoryPhoto(archive.id, id, photo);
      const { data: row, error } = await admin.from("memories").insert({
        id, archive_id: archive.id, title, type: photo ? "photo" : "journal",
        content, photo_path: photoPath, media_url: null, memory_date: date,
        tags, created_by: null
      }).select().single();
      if (error || !row) throw error || new Error("Memory could not be saved.");
      return mapMemoryRowWithResolvedMedia(row as MemoryRow, input.archiveSlug);
    } catch (error) {
      if (photoPath) await deleteStorageObject(photoPath);
      throw error;
    }
  }

  const store = await readStore();
  const archive = store.archives.find((item) => item.slug === input.archiveSlug);
  if (!archive || archive.visibility !== "public" || !archive.memorialMode) {
    throw new Error("This memorial is not open for public memories.");
  }
  if (photo) throw new Error("Photo uploads require configured storage.");
  const memory: Memory = { id, archiveSlug: archive.slug, type: "journal", title, content, date, tags };
  store.memories.unshift(memory);
  await writeStore(store);
  return memory;
}

export async function createVisitorMessage(
  archiveSlug: string,
  name: string,
  message: string
): Promise<VisitorMessage> {
  const trimmedName = name.trim();
  const trimmedMessage = message.trim();

  if (!trimmedName || !trimmedMessage) {
    throw new Error("Name and message are required.");
  }

  if (useSupabase) {
    const supabase = await createClient();
    const { data: archive } = await supabase
      .from("archives")
      .select("id")
      .eq("slug", archiveSlug)
      .maybeSingle();

    if (!archive) {
      throw new Error("Archive not found.");
    }

    const { data, error } = await supabase
      .from("visitor_messages")
      .insert({
        archive_id: (archive as any).id,
        visitor_name: trimmedName,
        message: trimmedMessage
      })
      .select()
      .single();

    if (error) throw error;

    return {
      id: data.id,
      archiveSlug,
      name: data.visitor_name,
      message: data.message,
      createdAt: data.created_at
    };
  }

  const store = await readStore();
  if (!store.visitorMessages) {
    store.visitorMessages = [];
  }

  const newMessage: VisitorMessage = {
    id: randomUUID(),
    archiveSlug,
    name: trimmedName,
    message: trimmedMessage,
    createdAt: new Date().toISOString()
  };

  store.visitorMessages.unshift(newMessage);
  await writeStore(store);

  return newMessage;
}

export async function deleteVisitorMessage(messageId: string): Promise<boolean> {
  if (useSupabase) {
    const supabase = await createClient();
    const { error } = await supabase
      .from("visitor_messages")
      .delete()
      .eq("id", messageId);

    if (error) throw error;
    return true;
  }

  const store = await readStore();
  if (store.visitorMessages) {
    store.visitorMessages = store.visitorMessages.filter((m) => m.id !== messageId);
    await writeStore(store);
  }
  return true;
}

export type ArchiveUpdateInput = {
  personName?: string;
  archiveName?: string;
  bio?: string;
  visibility?: ArchiveVisibility;
  profilePhotoUrl?: string | null;
  profilePhotoPath?: string | null;
  heroImagePositionX?: number | null;
  heroImagePositionY?: number | null;
  heroImageZoom?: number | null;
};

export async function updateArchive(
  slug: string,
  updates: ArchiveUpdateInput
) {
  if (useSupabase) {
    const supabase = await createClient();
    const payload: Record<string, unknown> = {};

    if (typeof updates.personName === "string") payload.person_name = updates.personName;
    if (typeof updates.archiveName === "string") payload.archive_name = updates.archiveName;
    if (typeof updates.bio === "string") payload.bio = updates.bio;
    if (typeof updates.visibility === "string") payload.visibility = updates.visibility;
    if (updates.profilePhotoUrl !== undefined) payload.profile_photo_url = updates.profilePhotoUrl;
    if (updates.profilePhotoPath !== undefined) payload.profile_photo_path = updates.profilePhotoPath;
    if (typeof updates.heroImagePositionX === "number") payload.hero_image_position_x = updates.heroImagePositionX;
    if (typeof updates.heroImagePositionY === "number") payload.hero_image_position_y = updates.heroImagePositionY;
    if (typeof updates.heroImageZoom === "number") payload.hero_image_zoom = updates.heroImageZoom;

    const { data, error } = await supabase
      .from("archives")
      .update(payload)
      .eq("slug", slug)
      .select()
      .single();

    if (error) throw error;
    return mapArchiveRowWithResolvedPhoto(data as ArchiveRow);
  }

  const store = await readStore();
  const archiveIndex = store.archives.findIndex((a) => a.slug === slug);
  if (archiveIndex < 0) {
    throw new Error("Archive not found.");
  }

  const existing = store.archives[archiveIndex];
  store.archives[archiveIndex] = {
    ...existing,
    ...(typeof updates.personName === "string" ? { personName: updates.personName } : {}),
    ...(typeof updates.archiveName === "string" ? { archiveName: updates.archiveName } : {}),
    ...(typeof updates.bio === "string" ? { bio: updates.bio } : {}),
    ...(typeof updates.visibility === "string" ? { visibility: updates.visibility } : {}),
    ...(updates.profilePhotoUrl !== undefined ? { profilePhotoUrl: updates.profilePhotoUrl || defaultProfilePhotoUrl } : {}),
    ...(updates.profilePhotoPath !== undefined ? { profilePhotoPath: updates.profilePhotoPath } : {}),
    ...(typeof updates.heroImagePositionX === "number" ? { heroImagePositionX: updates.heroImagePositionX } : {}),
    ...(typeof updates.heroImagePositionY === "number" ? { heroImagePositionY: updates.heroImagePositionY } : {}),
    ...(typeof updates.heroImageZoom === "number" ? { heroImageZoom: updates.heroImageZoom } : {})
  };

  await writeStore(store);
  return store.archives[archiveIndex];
}

export async function regenerateLegacyActivationCode(slug: string) {
  if (useSupabase) {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError
    } = await supabase.auth.getUser();

    if (userError || !user) {
      throw new Error("Authentication required to regenerate this code.");
    }

    const legacyActivationCode = await generateUniqueLegacyActivationCode();
    const { data, error } = await supabase
      .from("archives")
      .update({
        legacy_activation_code: legacyActivationCode,
        legacy_code_used_at: null,
        legacy_activated_by: null
      })
      .eq("slug", slug)
      .eq("owner_id", user.id)
      .eq("memorial_mode", false)
      .select()
      .single();

    if (error) {
      throw error;
    }

    await supabase
      .from("legacy_activation_requests")
      .update({ status: "review_closed" })
      .eq("archive_id", data.id)
      .eq("status", "pending_memorial_review");

    return mapArchiveRowWithResolvedPhoto(data as ArchiveRow);
  }

  const store = await readStore();
  const archiveIndex = store.archives.findIndex((a) => a.slug === slug);

  if (archiveIndex < 0) {
    throw new Error("Archive not found.");
  }

  if (store.archives[archiveIndex].memorialMode) {
    throw new Error("Memorial Archives do not use Legacy Activation Codes.");
  }

  const legacyActivationCode = await generateUniqueLegacyActivationCode(
    new Set(
      store.archives
        .filter((archive) => archive.slug !== slug)
        .map((archive) => archive.legacyActivationCode)
        .filter((code): code is string => Boolean(code))
    )
  );

  store.archives[archiveIndex] = {
    ...store.archives[archiveIndex],
    legacyActivationCode,
    legacyCodeUsedAt: null,
    legacyActivatedBy: null
  };

  await writeStore(store);
  return store.archives[archiveIndex];
}
