import { createMcpHandler } from "agents/mcp/server";
import { createMcpServer } from "./server.js";

// Create the MCP handler once at module level.
// It calls our factory function on every request to build a fresh McpServer.
const mcpHandler = createMcpHandler(createMcpServer);

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Route /mcp to the MCP handler
    if (url.pathname === "/mcp") {
      return mcpHandler(request, env, ctx);
    }

    // All other paths return 404
    return new Response("Not Found", { status: 404 });
  },
};
