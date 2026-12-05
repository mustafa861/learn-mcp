import { z } from "zod";

export const getTimeTool = {
  name: "get_time",
  config: {
    description: "Get the current time in a specific timezone (IANA format, e.g. 'Asia/Karachi', 'America/New_York'). If no timezone is provided, returns UTC time.",
    inputSchema: {
      timezone: z.string().optional(),
    },
  },
  handler: async ({ timezone }: { timezone?: string }) => {
    const tz = timezone || "UTC";

    try {
      const now = new Date();
      const formatter = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        dateStyle: "full",
        timeStyle: "long",
      });
      const timeString = formatter.format(now);

      return {
        content: [
          {
            type: "text" as const,
            text: `Current time in ${tz}: ${timeString}`,
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error: Invalid timezone "${tz}". Please use an IANA timezone format (e.g., 'Asia/Karachi', 'America/New_York', 'Europe/London').`,
          },
        ],
        isError: true,
      };
    }
  },
};
