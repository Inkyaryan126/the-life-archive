import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

async function run() {
  const root = process.cwd();
  const action = fs.readFileSync("app/archive/[slug]/actions.ts", "utf8");
  const random = fs.readFileSync("app/archive/[slug]/random/page.tsx", "utf8");
  const form = fs.readFileSync("app/archive/[slug]/share-memory/page.tsx", "utf8");
  assert.match(action, /!account\.user \|\| !account\.archives\.some/);
  assert.ok(action.includes("getVisitorMessages(slug)"));
  assert.ok(action.includes("sourceTributeId: tribute.id"));
  assert.ok(random.includes("/share-memory"));
  assert.ok(form.includes("archive?.memorialMode"));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tla-tribute-test-"));
  const previous = process.env.USE_SUPABASE;
  try {
    process.chdir(tmp);
    process.env.USE_SUPABASE = "false";
    const db = await import("../lib/archive-data");
    const archive = await db.createArchive({
      archiveName: "Test memorial",
      personName: "Test person",
      bio: "",
      profilePhotoUrl: "",
      visibility: "public",
      memorialMode: true,
      relationshipToOwner: "friend"
    });
    const first = await db.createMemory({
      archiveSlug: archive.slug, title: "Owner memory", content: "A memory",
      type: "journal", tags: []
    });
    assert.ok(first);
    const tribute = await db.createVisitorMessage(archive.slug, "A friend", "A shared story");
    assert.equal((await db.getMemoriesByArchiveSlug(archive.slug)).length, 1);
    const input = {
      sourceTributeId: tribute.id, archiveSlug: archive.slug,
      title: `Remembered by ${tribute.name}`, type: "journal" as const,
      content: tribute.message, tags: ["guestbook-tribute"]
    };
    const approved = await db.createMemory(input);
    assert.equal(approved?.id, tribute.id);
    assert.equal((await db.createMemory(input))?.id, tribute.id);
    assert.equal((await db.getMemoriesByArchiveSlug(archive.slug)).length, 2);
    assert.equal((await db.getRandomMemory(archive.slug, first.id))?.content, tribute.message);
  } finally {
    process.chdir(root);
    if (previous === undefined) delete process.env.USE_SUPABASE;
    else process.env.USE_SUPABASE = previous;
    fs.rmSync(tmp, {recursive: true, force: true});
  }
  console.log("Memorial tributes enter random memory rotation only after promotion; retries do not duplicate memories.");
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
