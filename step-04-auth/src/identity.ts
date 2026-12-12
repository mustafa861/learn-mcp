export type Role = "member" | "admin" | "owner";

export type Identity = {
  userId: string;
  orgId: string;
  role: Role;
};

export function notePrefix(identity: Identity): string {
  return `org:${identity.orgId}:user:${identity.userId}:note:`;
}

export function noteKey(identity: Identity, noteId: string): string {
  return `${notePrefix(identity)}${noteId}`;
}

export function parseNoteId(identity: Identity, key: string): string | null {
  const prefix = notePrefix(identity);
  if (!key.startsWith(prefix)) return null;
  return key.slice(prefix.length);
}
