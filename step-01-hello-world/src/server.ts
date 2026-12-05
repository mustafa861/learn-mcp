import { McpServer } from "@modelcontextprotocol/server";
import { greetTool } from "./tools/greet.js";
import { getTimeTool } from "./tools/get-time.js";

/**
 * Factory function that creates a fresh MCP server for each request.
 * This ensures no state is shared between requests.
 */
export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "1.0.0",
  });

  // Register tools
  server.registerTool(greetTool.name, greetTool.config, greetTool.handler);
  server.registerTool(getTimeTool.name, getTimeTool.config, getTimeTool.handler);

  return server;
}
