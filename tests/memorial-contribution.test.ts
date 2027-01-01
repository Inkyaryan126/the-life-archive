import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

async function run() {
  const root = process.cwd();
  const action = fs.readFileSync("app/archive/[slug]/actions.ts", "utf8");
  const random = fs.readFileSync("app/archive/[slug]/random/page.tsx", "utf8");
  const form = fs.readFileSync("app/archive/[slug]/share-memory/page.tsx", "utf8");
  const component = fs.readFileSync("components/PublicMemorialMemoryForm.tsx", "utf8");
  const page = fs.readFileSync("app/archive/[slug]/page.tsx", "utf8");
  const data = fs.readFileSync("lib/archive-data.ts", "utf8");
  assert.match(action, /submitPublicMemoryAction/);
  assert.match(action, /createPublicMemorialMemory\(\{/);
  assert.match(action, /failClosed: true/);
  assert.match(action, /archive\.visibility !== "public"/);
  assert.doesNotMatch(page, /Guestbook|getVisitorMessages|visitorMessages/);
  assert.doesNotMatch(form, /Guestbook/);
  assert.match(form, /PublicMemorialMemoryForm/);
  assert.match(component, /submitPublicMemoryAction/);
  assert.match(component, /View your memory/);
  assert.match(random, /archive\.memorialMode && archive\.visibility === "public"/);
  const writer = data.slice(data.indexOf("export async function createPublicMemorialMemory"), data.indexOf("export async function createVisitorMessage"));
  assert.match(writer, /\.eq\("visibility", "public"\)\.eq\("memorial_mode", true\)/);
  assert.match(writer, /\.from\("memories"\)\.insert/);
  assert.doesNotMatch(writer, /visitor_messages|createVisitorMessage/);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tla-public-memory-test-"));
  const previous = process.env.USE_SUPABASE;
  try {
    process.chdir(tmp);
    process.env.USE_SUPABASE = "false";
    const db = await import("../lib/archive-data");
    const archive = await db.createArchive({ archiveName: "Test memorial", personName: "Test person", bio: "", profilePhotoUrl: "", visibility: "public", memorialMode: true, relationshipToOwner: "friend" });
    const original = await db.createMemory({ archiveSlug: archive.slug, title: "Owner memory", content: "Original story", type: "journal", tags: [] });
    assert.ok(original);
    const memory = await db.createPublicMemorialMemory({ archiveSlug: archive.slug, name: "A friend", content: "A shared story" });
    assert.equal(memory.title, "Remembered by A friend");
    assert.equal(memory.type, "journal");
    assert.equal((await db.getMemoriesByArchiveSlug(archive.slug)).length, 2);
    assert.equal((await db.getRandomMemory(archive.slug, original.id))?.id, memory.id);
    assert.equal((await db.getVisitorMessages(archive.slug)).length, 0);
    await assert.rejects(() => db.createPublicMemorialMemory({ archiveSlug: archive.slug, name: "A friend", content: " " }));
    const privateArchive = await db.createArchive({ archiveName: "Private memorial", personName: "Private person", bio: "", profilePhotoUrl: "", visibility: "private", memorialMode: true, relationshipToOwner: "friend" });
    await assert.rejects(() => db.createPublicMemorialMemory({ archiveSlug: privateArchive.slug, name: "A friend", content: "Not public" }));
    const livingArchive = await db.createArchive({ archiveName: "Living archive", personName: "Living person", bio: "", profilePhotoUrl: "", visibility: "public", memorialMode: false, relationshipToOwner: "friend" });
    await assert.rejects(() => db.createPublicMemorialMemory({ archiveSlug: livingArchive.slug, name: "A friend", content: "Not a memorial" }));
  } finally {
    process.chdir(root);
    if (previous === undefined) delete process.env.USE_SUPABASE;
    else process.env.USE_SUPABASE = previous;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log("Public memories immediately enter QR rotation, with private archives protected.");
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
