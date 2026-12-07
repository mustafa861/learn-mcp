import { createMcpHandler } from "agents/mcp/server";
import { createMcpServer } from "./server.js";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Route /mcp to the MCP handler
    if (url.pathname === "/mcp") {
      // Create a factory function that closes over env
      const factory = () => createMcpServer(env);
      const mcpHandler = createMcpHandler(factory);
      return mcpHandler(request, env, ctx);
    }

    // All other paths return 404
    return new Response("Not Found", { status: 404 });
  },
};
