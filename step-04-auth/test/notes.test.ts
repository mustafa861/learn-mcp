import { describe, expect, it, beforeEach } from "vitest";
import { noteKey, notePrefix, parseNoteId, type Identity } from "../src/identity.js";
import { createNote, deleteNote, getNote, listNotes, type NoteRecord } from "../src/notes.js";

class FakeKV {
  private store = new Map<string, string>();

  async get(key: string, type?: "json"): Promise<unknown> {
    const raw = this.store.get(key);
    if (raw === undefined) return null;
    return type === "json" ? JSON.parse(raw) : raw;
  }

  async put(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async list(options?: { prefix?: string }): Promise<{ keys: Array<{ name: string }> }> {
    const prefix = options?.prefix ?? "";
    const names = [...this.store.keys()].filter((name) => name.startsWith(prefix));
    return { keys: names.map((name) => ({ name })) };
  }
}

function makeEnv(): Env {
  return { NOTES: new FakeKV() } as unknown as Env;
}

const alice: Identity = { userId: "user-alice", orgId: "org-acme", role: "member" };
const bob: Identity = { userId: "user-bob", orgId: "org-acme", role: "member" };
const carol: Identity = { userId: "user-carol", orgId: "org-globex", role: "member" };

describe("note identity scoping", () => {
  beforeEach(() => {
    // each test builds its own env; this hook is a placeholder for symmetry
  });

  it("stores notes under an org- and user-scoped key", async () => {
    const env = makeEnv();
    const note = await createNote(env, alice, "Roadmap", "Q1 plan");
    expect(note.orgId).toBe(alice.orgId);
    expect(note.userId).toBe(alice.userId);
    expect(await env.NOTES.get(noteKey(alice, note.id))).not.toBeNull();
    expect(await env.NOTES.get(noteKey(bob, note.id))).toBeNull();
  });

  it("lists only the caller's own notes within the same company", async () => {
    const env = makeEnv();
    const aliceNote = await createNote(env, alice, "Alice private", "secret");
    const bobNote = await createNote(env, bob, "Bob private", "secret");

    const aliceNotes = await listNotes(env, alice);
    const bobNotes = await listNotes(env, bob);

    expect(aliceNotes.map((n) => n.id)).toEqual([aliceNote.id]);
    expect(bobNotes.map((n) => n.id)).toEqual([bobNote.id]);
  });

  it("never returns another company's notes with the same user", async () => {
    const env = makeEnv();
    const carolNote = await createNote(env, carol, "Globex note", "secret");
    // Same user id, different company: the key includes the company.
    const impostor: Identity = { userId: carol.userId, orgId: "org-acme", role: "member" };
    expect(await getNote(env, impostor, carolNote.id)).toBeNull();
    expect(await listNotes(env, impostor)).toEqual([]);
  });

  it("cannot get or delete another user's note by id", async () => {
    const env = makeEnv();
    const aliceNote = await createNote(env, alice, "Alice private", "secret");

    expect(await getNote(env, bob, aliceNote.id)).toBeNull();

    const deletion = await deleteNote(env, bob, aliceNote.id);
    expect(deletion.deleted).toBe(false);
    expect(await getNote(env, alice, aliceNote.id)).not.toBeNull();
  });

  it("filters tampered records whose payload points at another company", async () => {
    const env = makeEnv();
    const forged: NoteRecord = {
      id: "note_forged",
      title: "Forged",
      content: "payload claims another org",
      createdAt: new Date().toISOString(),
      orgId: "org-globex",
      userId: "user-alice",
    };
    // Put the forged record under Alice's key prefix but with a foreign orgId.
    await env.NOTES.put(noteKey(alice, forged.id), JSON.stringify(forged));

    expect(await getNote(env, alice, forged.id)).toBeNull();
    expect(await listNotes(env, alice)).toEqual([]);
  });

  it("parses note ids only from this identity's prefix", () => {
    expect(notePrefix(alice)).toBe("org:org-acme:user:user-alice:note:");
    expect(parseNoteId(alice, noteKey(alice, "abc"))).toBe("abc");
    expect(parseNoteId(alice, noteKey(bob, "abc"))).toBeNull();
  });
});
