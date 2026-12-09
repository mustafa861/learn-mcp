import { createMcpHandler } from "agents/mcp/server";
import { createMcpServer } from "./server.js";

// Create a factory that closes over env (will be set per request)
let envRef: Env | undefined;

const factory = (): ReturnType<typeof createMcpServer> => {
  if (!envRef) {
    throw new Error("Environment not set");
  }
  return createMcpServer(envRef);
};

// Create the MCP handler ONCE at module level
// This handler has a notify property for sending list-changed notifications
const mcpHandler = createMcpHandler(factory);

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // Set env for this request
    envRef = env;

    const url = new URL(request.url);

    // Route /mcp to the MCP handler
    if (url.pathname === "/mcp") {
      return mcpHandler(request, env, ctx);
    }

    // All other paths return 404
    return new Response("Not Found", { status: 404 });
  },
};

// Export notify for tools to emit list-changed notifications
export const notify = mcpHandler.notify;
