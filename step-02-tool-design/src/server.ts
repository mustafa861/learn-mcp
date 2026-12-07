import { McpServer } from "@modelcontextprotocol/server";
import { listNotesTool } from "./tools/list-notes.js";
import { getNoteTool } from "./tools/get-note.js";
import { createNoteTool } from "./tools/create-note.js";
import { deleteNoteTool } from "./tools/delete-note.js";

/**
 * Factory function that creates a fresh MCP server for each request.
 * This ensures no state is shared between requests.
 *
 * The context parameter provides access to the Worker's env (including NOTES KV).
 */
export function createMcpServer(ctx: any): McpServer {
  const env = ctx.env as Env;

  const server = new McpServer({
    name: "learn-mcp-step-02",
    version: "1.0.0",
  });

  // Register note tools
  // List and get are read-only
  server.registerTool(
    listNotesTool.name,
    listNotesTool.config,
    async () => listNotesTool.handler(env)
  );

  server.registerTool(
    getNoteTool.name,
    getNoteTool.config,
    async (params: { id: string }) => getNoteTool.handler(params, env)
  );

  // Create and delete modify data
  server.registerTool(
    createNoteTool.name,
    createNoteTool.config,
    async (params: { title: string; content: string }) => createNoteTool.handler(params, env)
  );

  server.registerTool(
    deleteNoteTool.name,
    deleteNoteTool.config,
    async (params: { id: string }) => deleteNoteTool.handler(params, env)
  );

  return server;
}
