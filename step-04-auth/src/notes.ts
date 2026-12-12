import { noteKey, notePrefix, parseNoteId, type Identity } from "./identity.js";

export type NoteRecord = {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  orgId: string;
  userId: string;
};

export async function listNotes(env: Env, identity: Identity): Promise<NoteRecord[]> {
  const { keys } = await env.NOTES.list({ prefix: notePrefix(identity) });
  const notes = await Promise.all(keys.map((key) => env.NOTES.get<NoteRecord>(key.name, "json")));
  return notes.filter(
    (note): note is NoteRecord =>
      note !== null && note.orgId === identity.orgId && note.userId === identity.userId,
  );
}

export async function getNote(env: Env, identity: Identity, id: string): Promise<NoteRecord | null> {
  const note = await env.NOTES.get<NoteRecord>(noteKey(identity, id), "json");
  if (!note || note.orgId !== identity.orgId || note.userId !== identity.userId) return null;
  return note;
}

export async function createNote(
  env: Env,
  identity: Identity,
  title: string,
  content: string,
): Promise<NoteRecord> {
  const id = `note_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const note: NoteRecord = {
    id,
    title,
    content,
    createdAt: new Date().toISOString(),
    orgId: identity.orgId,
    userId: identity.userId,
  };
  await env.NOTES.put(noteKey(identity, id), JSON.stringify(note));
  return note;
}

export async function deleteNote(
  env: Env,
  identity: Identity,
  id: string,
): Promise<{ deleted: boolean; id: string; message: string }> {
  const key = noteKey(identity, id);
  const existing = await env.NOTES.get(key);
  await env.NOTES.delete(key);
  const message = existing
    ? `Successfully deleted note with ID "${id}".`
    : `Note with ID "${id}" was already deleted or never existed.`;
  return { deleted: existing !== null, id, message };
}

export function noteIdFromKey(identity: Identity, key: string): string | null {
  return parseNoteId(identity, key);
}
