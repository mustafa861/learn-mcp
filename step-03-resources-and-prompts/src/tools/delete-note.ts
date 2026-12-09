import { z } from "zod";
import { notify } from "../index.js";

export const deleteNoteTool = {
  name: "delete_note",
  config: {
    title: "Delete Note",
    description: "Permanently delete a note by its ID. This operation cannot be undone. Returns confirmation of deletion. If the note doesn't exist, still returns success (idempotent). Use list_notes to see all note IDs before deleting.",
    inputSchema: {
      id: z
        .string()
        .min(1, "Note ID is required")
        .max(100, "Note ID too long")
        .describe("The unique identifier of the note to delete"),
    },
    outputSchema: z.object({
      deleted: z.boolean(),
      id: z.string(),
      message: z.string(),
    }),
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
    },
  },
  handler: async ({ id }: { id: string }, env: Env) => {
    try {
      // Check if note exists first (for better user feedback)
      const exists = await env.NOTES.get(id);

      // Delete the note (idempotent - doesn't fail if not found)
      await env.NOTES.delete(id);

      // Notify clients that resources list has changed
      notify.resourcesChanged();

      const deleted = !!exists;
      const message = deleted
        ? `Successfully deleted note with ID "${id}".`
        : `Note with ID "${id}" was already deleted or never existed.`;

      return {
        content: [
          {
            type: "text" as const,
            text: message,
          },
        ],
        structuredContent: {
          deleted,
          id,
          message,
        },
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error deleting note: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  },
};
