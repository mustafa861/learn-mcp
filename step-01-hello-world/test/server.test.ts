import { describe, it, expect } from "vitest";
import worker from "../src/index";

interface McpResponse {
  jsonrpc: string;
  id: string;
  result?: {
    content: Array<{
      type: string;
      text: string;
    }>;
  };
  error?: unknown;
}

describe("MCP Server - Stateless Behavior", () => {
  it("handles 20 concurrent greet requests without mixing responses", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `Person${i}`);

    // Create 20 concurrent MCP tool call requests
    const requests = names.map((name) => {
      const mcpRequest = {
        jsonrpc: "2.0",
        id: `test-${name}`,
        method: "tools/call",
        params: {
          name: "greet",
          arguments: { name },
        },
      };

      return fetch("https://test.workers.dev/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mcpRequest),
      });
    });

    // Execute all requests concurrently
    const responses = await Promise.all(requests);

    // Parse all responses
    const results = await Promise.all(
      responses.map(async (res) => {
        expect(res.status).toBe(200);
        return res.json() as Promise<McpResponse>;
      })
    );

    // Verify each response contains the correct name
    results.forEach((result, index) => {
      const expectedName = names[index];

      expect(result.jsonrpc).toBe("2.0");
      expect(result.id).toBe(`test-${expectedName}`);
      expect(result.result).toBeDefined();
      expect(result.result?.content).toBeDefined();
      expect(result.result?.content[0]).toBeDefined();
      expect(result.result?.content[0].type).toBe("text");

      // The critical check: response must contain THIS request's name, not another's
      const responseText = result.result?.content[0].text || "";
      expect(responseText).toContain(expectedName);

      // Ensure it doesn't contain any other person's name
      names.forEach((otherName) => {
        if (otherName !== expectedName) {
          expect(responseText).not.toContain(otherName);
        }
      });
    });
  });
});
