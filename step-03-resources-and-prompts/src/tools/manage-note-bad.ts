import { z } from "zod";

/**
 * THIS IS A DELIBERATELY BAD TOOL DESIGN FOR EDUCATIONAL PURPOSES.
 * DO NOT USE THIS PATTERN IN PRODUCTION.
 *
 * This tool demonstrates common mistakes in MCP tool design:
 * 1. Vague name that doesn't describe the action
 * 2. Generic description that doesn't help the model choose correctly
 * 3. Loose input schema with no constraints
 * 4. Combines read and write operations (violates MCP best practices)
 * 5. Missing or incomplete annotations
 * 6. No structured output
 */
export const badNoteTool = {
  name: "note",
  config: {
    // Missing 'title' annotation (required for directory submission)
    description: "Does something with notes.",
    inputSchema: {
      // Vague parameter name
      action: z.string().optional().describe("What to do"),
      // Everything is optional - no required fields
      id: z.string().optional(),
      title: z.string().optional(),
      content: z.string().optional(),
      // No length limits, no enums for 'action'
    },
    // Missing readOnlyHint, destructiveHint - host can't make safe permission choices
    annotations: {},
  },
  handler: async (params: any, env: Env) => {
    // No input validation
    const { action, id, title, content } = params || {};

    try {
      // Combining read and write operations in one tool
      if (action === "list") {
        const { keys } = await env.NOTES.list();
        const notes = await Promise.all(
          keys.map(async (key) => {
            const note = await env.NOTES.get(key.name, "json");
            return note;
          })
        );
        // No structured output
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(notes),
            },
          ],
        };
      }

      if (action === "get") {
        if (!id) {
          // Poor error message, no recovery hint
          return {
            content: [{ type: "text" as const, text: "Missing ID" }],
            isError: true,
          };
        }
        const note = await env.NOTES.get(id, "json");
        return {
          content: [
            {
              type: "text" as const,
              text: note ? JSON.stringify(note) : "Not found",
            },
          ],
        };
      }

      if (action === "create") {
        // No validation of title or content
        const noteId = `note_${Date.now()}`;
        const note = { id: noteId, title, content, createdAt: new Date().toISOString() };
        await env.NOTES.put(noteId, JSON.stringify(note));
        // Bare success with no details
        return {
          content: [{ type: "text" as const, text: "OK" }],
        };
      }

      if (action === "delete") {
        if (!id) {
          return {
            content: [{ type: "text" as const, text: "Missing ID" }],
            isError: true,
          };
        }
        await env.NOTES.delete(id);
        // No confirmation of what was deleted
        return {
          content: [{ type: "text" as const, text: "Deleted" }],
        };
      }

      // Unclear error when action is unrecognized
      return {
        content: [{ type: "text" as const, text: "Bad action" }],
        isError: true,
      };
    } catch (error) {
      // Opaque error message
      return {
        content: [{ type: "text" as const, text: "Error" }],
        isError: true,
      };
    }
  },
};
