import { z } from "zod";

export const listNotesTool = {
  name: "list_notes",
  config: {
    title: "List Notes",
    description: "List all notes with their IDs, titles, and content. Returns the complete list of stored notes. Use get_note if you need to retrieve a specific note by ID.",
    inputSchema: {},
    outputSchema: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        content: z.string(),
        createdAt: z.string(),
      })
    ),
    annotations: {
      readOnlyHint: true,
    },
  },
  handler: async (env: Env) => {
    try {
      // List all keys in the KV namespace
      const { keys } = await env.NOTES.list();

      if (keys.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: "No notes found. Use create_note to add a new note.",
            },
          ],
          structuredContent: [],
        };
      }

      // Fetch all notes
      const notes = (
        await Promise.all(keys.map((key) => env.NOTES.get(key.name, "json")))
      ).filter(
        (n): n is { id: string; title: string; content: string; createdAt: string } =>
          n !== null && typeof n === "object"
      );

      const shown = notes.slice(0, 20);
      const lines = shown.map((n) => `- ${n.id}: ${n.title}`);
      const more = notes.length > 20 ? `\n...and ${notes.length - 20} more.` : "";
      const text = `Found ${notes.length} note${notes.length === 1 ? "" : "s"}.\n${lines.join("\n")}${more}`;

      return {
        content: [
          {
            type: "text" as const,
            text,
          },
        ],
        structuredContent: notes,
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error listing notes: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  },
};
