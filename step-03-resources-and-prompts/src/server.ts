import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { z } from "zod";
import { listNotesTool } from "./tools/list-notes.js";
import { getNoteTool } from "./tools/get-note.js";
import { createNoteTool } from "./tools/create-note.js";
import { deleteNoteTool } from "./tools/delete-note.js";

type NoteVariables = { id: string };

type NoteRecord = {
  id: string;
  title: string;
  content: string;
  createdAt: string;
};

/**
 * Factory function that creates a fresh MCP server for each request.
 * This ensures no state is shared between requests.
 *
 * The env parameter provides access to the Worker's KV namespace (NOTES).
 */
export function createMcpServer(env: Env): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-03",
    version: "1.0.0",
  });

  // Register note tools
  // List and get are read-only
  server.registerTool(
    listNotesTool.name,
    listNotesTool.config,
    async () => listNotesTool.handler(env)
  );

  server.registerTool(
    getNoteTool.name,
    getNoteTool.config,
    async (params: { id: string }) => getNoteTool.handler(params, env)
  );

  // Create and delete modify data
  server.registerTool(
    createNoteTool.name,
    createNoteTool.config,
    async (params: { title: string; content: string }) => createNoteTool.handler(params, env)
  );

  server.registerTool(
    deleteNoteTool.name,
    deleteNoteTool.config,
    async (params: { id: string }) => deleteNoteTool.handler(params, env)
  );

  // Register resources: expose each note as a resource
  // Using a resource template: note://{id}
  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      list: async () => {
        const { keys } = await env.NOTES.list();
        const notes = await Promise.all(
          keys.map(async (key) => env.NOTES.get<NoteRecord>(key.name, "json"))
        );

        return {
          resources: keys
            .map((key, index) => ({ key, note: notes[index] }))
            .filter(
              (entry): entry is { key: typeof keys[number]; note: NoteRecord } =>
                entry.note !== null
            )
            .map(({ key, note }) => ({
              uri: `note://${key.name}`,
              name: note.title,
              mimeType: "text/plain",
            })),
        };
      },
    }),
    {
      title: "Note",
      description: "A single note by its ID",
      mimeType: "text/plain",
    },
    async (uri: URL, variables: Record<string, string | string[]>) => {
      const id = variables.id as string;
      const note = await env.NOTES.get(id, "json");
      if (!note) {
        throw new Error(`Note with ID "${id}" not found`);
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/plain",
            text: `Title: ${(note as any).title}\n\nContent: ${(note as any).content}`,
          },
        ],
      };
    }
  );

  // Register a prompt: summarize_notes with optional tag argument
  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize Notes",
      description: "Generate a summary of all notes, optionally filtered by tag",
      argsSchema: {
        tag: z.string().optional().describe("Optional tag to filter notes (not implemented, for demo)"),
      },
    },
    async ({ tag }) => {
      const filterText = tag ? ` with tag "${tag}"` : "";
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Please summarize all my notes${filterText}. Use the list_notes tool to get all notes, then provide a concise summary.`,
            },
          },
        ],
      };
    }
  );

  return server;
}
