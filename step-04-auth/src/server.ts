import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { z } from "zod";
import { notePrefix, parseNoteId, type Identity } from "./identity.js";
import { createNote, deleteNote, getNote, listNotes } from "./notes.js";

function textResult(text: string, isError = false) {
  return {
    content: [{ type: "text" as const, text }],
    ...(isError ? { isError: true } : {}),
  };
}

export function createMcpServer(env: Env, identity: Identity): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-04",
    version: "1.0.0",
  });

  server.registerTool(
    "list_notes",
    {
      title: "List Notes",
      description: "List notes for the signed-in user in the selected company. Returns only the caller's own notes.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const notes = await listNotes(env, identity);
        const shown = notes.slice(0, 20);
        const lines = shown.map((n) => `- ${n.id}: ${n.title}`);
        const more = notes.length > 20 ? `\n...and ${notes.length - 20} more.` : "";
        const text = `Found ${notes.length} note${notes.length === 1 ? "" : "s"} for this user in this company.\n${lines.join("\n")}${more}`;
        return { content: [{ type: "text" as const, text }], structuredContent: notes };
      } catch (error) {
        return textResult(`Error listing notes: ${error instanceof Error ? error.message : String(error)}`, true);
      }
    },
  );

  server.registerTool(
    "get_note",
    {
      title: "Get Note",
      description: "Retrieve one of the signed-in user's notes by ID within the selected company.",
      inputSchema: z.object({
        id: z.string().min(1).max(200).describe("The note ID"),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => {
      try {
        const note = await getNote(env, identity, id);
        if (!note) {
          return textResult(`Note with ID "${id}" not found. Use list_notes to see your notes.`, true);
        }
        return {
          content: [{ type: "text" as const, text: `Retrieved note: ${note.title}` }],
          structuredContent: note,
        };
      } catch (error) {
        return textResult(`Error retrieving note: ${error instanceof Error ? error.message : String(error)}`, true);
      }
    },
  );

  server.registerTool(
    "create_note",
    {
      title: "Create Note",
      description: "Create a new note for the signed-in user in the selected company.",
      inputSchema: z.object({
        title: z.string().min(1).max(200).describe("The title of the note"),
        content: z.string().min(1).max(10000).describe("The content/body of the note"),
      }),
      annotations: { readOnlyHint: false, idempotentHint: false },
    },
    async ({ title, content }) => {
      try {
        const note = await createNote(env, identity, title, content);
        return {
          content: [{ type: "text" as const, text: `Created note "${title}" with ID "${note.id}".` }],
          structuredContent: note,
        };
      } catch (error) {
        return textResult(`Error creating note: ${error instanceof Error ? error.message : String(error)}`, true);
      }
    },
  );

  server.registerTool(
    "delete_note",
    {
      title: "Delete Note",
      description: "Delete one of the signed-in user's notes by ID within the selected company.",
      inputSchema: z.object({
        id: z.string().min(1).max(200).describe("The note ID"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ id }) => {
      try {
        const result = await deleteNote(env, identity, id);
        return {
          content: [{ type: "text" as const, text: result.message }],
          structuredContent: result,
        };
      } catch (error) {
        return textResult(`Error deleting note: ${error instanceof Error ? error.message : String(error)}`, true);
      }
    },
  );

  server.registerTool(
    "list_company_members",
    {
      title: "List Company Members",
      description: "Admin-only. List members of the selected company. Non-admin members receive an error.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      // Role comes from the membership table lookup done on every /mcp request.
      if (identity.role !== "admin" && identity.role !== "owner") {
        return textResult("Forbidden: admin role required for this company.", true);
      }
      try {
        const { drizzle } = await import("drizzle-orm/d1");
        const { eq } = await import("drizzle-orm");
        const schema = await import("./auth-schema.js");
        const db = drizzle(env.DB, { schema });
        const members = await db
          .select({
            userId: schema.member.userId,
            role: schema.member.role,
            createdAt: schema.member.createdAt,
            email: schema.user.email,
            name: schema.user.name,
          })
          .from(schema.member)
          .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
          .where(eq(schema.member.organizationId, identity.orgId));

        const text = members
          .map((m) => `- ${m.name || m.email} (${m.email}) — ${m.role}`)
          .join("\n");
        return {
          content: [{ type: "text" as const, text: `Company members (${members.length}):\n${text}` }],
          structuredContent: members,
        };
      } catch (error) {
        return textResult(`Error listing members: ${error instanceof Error ? error.message : String(error)}`, true);
      }
    },
  );

  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      list: async () => {
        const notes = await listNotes(env, identity);
        return {
          resources: notes.map((note) => ({
            uri: `note://${note.id}`,
            name: note.title,
            mimeType: "text/plain",
          })),
        };
      },
    }),
    {
      title: "Note",
      description: "A single note by ID (scoped to the signed-in user and selected company)",
      mimeType: "text/plain",
    },
    async (uri: URL, variables: Record<string, string | string[]>) => {
      const id = variables.id as string;
      const note = await getNote(env, identity, id);
      if (!note) {
        throw new Error(`Note with ID "${id}" not found`);
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/plain",
            text: `Title: ${note.title}\n\nContent: ${note.content}`,
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize Notes",
      description: "Generate a summary of the current user's notes in the selected company",
      argsSchema: {
        focus: z.string().optional().describe("Optional focus for the summary"),
      },
    },
    async ({ focus }) => {
      const focusText = focus ? ` Focus on: ${focus}.` : "";
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Please summarize my notes for the current company. Use the list_notes tool to get my notes, then provide a concise summary.${focusText}`,
            },
          },
        ],
      };
    },
  );

  return server;
}
