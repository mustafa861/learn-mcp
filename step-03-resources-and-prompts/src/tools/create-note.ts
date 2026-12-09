import { z } from "zod";
import { notify } from "../index.js";

export const createNoteTool = {
  name: "create_note",
  config: {
    title: "Create Note",
    description: "Create a new note with a title and content. Automatically generates a unique ID for the note. Returns the created note including its ID. Does NOT modify existing notes — use this only for new notes.",
    inputSchema: {
      title: z
        .string()
        .min(1, "Title is required")
        .max(200, "Title too long (max 200 characters)")
        .describe("The title of the note"),
      content: z
        .string()
        .min(1, "Content is required")
        .max(10000, "Content too long (max 10000 characters)")
        .describe("The content/body of the note"),
    },
    outputSchema: z.object({
      id: z.string(),
      title: z.string(),
      content: z.string(),
      createdAt: z.string(),
    }),
    annotations: {
      readOnlyHint: false,
      idempotentHint: false,
    },
  },
  handler: async ({ title, content }: { title: string; content: string }, env: Env) => {
    try {
      // Generate a unique ID using timestamp and random string
      const id = `note_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

      const note = {
        id,
        title,
        content,
        createdAt: new Date().toISOString(),
      };

      // Store in KV
      await env.NOTES.put(id, JSON.stringify(note));

      // Notify clients that resources list has changed
      notify.resourcesChanged();

      const summary = `Created note "${title}" with ID "${id}".`;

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
            text: `Error creating note: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  },
};
