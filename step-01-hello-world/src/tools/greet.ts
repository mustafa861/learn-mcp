import { z } from "zod";

export const greetTool = {
  name: "greet",
  config: {
    description: "Greet someone by name with a friendly message",
    inputSchema: {
      name: z.string().min(1, "Name is required"),
    },
  },
  handler: async ({ name }: { name: string }) => {
    const greeting = `Hello, ${name}! Welcome to the MCP server.`;

    return {
      content: [
        {
          type: "text" as const,
          text: greeting,
        },
      ],
    };
  },
};
