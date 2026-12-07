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
      const notes = await Promise.all(
        keys.map(async (key) => {
          const note = await env.NOTES.get(key.name, "json");
          return note;
        })
      );

      const summary = `Found ${notes.length} note${notes.length === 1 ? "" : "s"}.`;

      return {
        content: [
          {
            type: "text" as const,
            text: summary,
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
