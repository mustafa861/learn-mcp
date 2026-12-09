import { z } from "zod";

export const getNoteTool = {
  name: "get_note",
  config: {
    title: "Get Note",
    description: "Retrieve a specific note by its ID. Returns the note's title and content. If the note doesn't exist, returns an error. Use list_notes to see all available note IDs.",
    inputSchema: {
      id: z
        .string()
        .min(1, "Note ID is required")
        .max(100, "Note ID too long")
        .describe("The unique identifier of the note to retrieve"),
    },
    outputSchema: z.object({
      id: z.string(),
      title: z.string(),
      content: z.string(),
      createdAt: z.string(),
    }),
    annotations: {
      readOnlyHint: true,
    },
  },
  handler: async ({ id }: { id: string }, env: Env) => {
    try {
      const note = await env.NOTES.get(id, "json");

      if (!note) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Note with ID "${id}" not found. Use list_notes to see all available notes.`,
            },
          ],
          isError: true,
        };
      }

      const summary = `Retrieved note: ${(note as any).title}`;

      return {
        content: [
          {
            type: "text" as const,
            text: summary,
          },
        ],
        structuredContent: note,
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error retrieving note: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  },
};
