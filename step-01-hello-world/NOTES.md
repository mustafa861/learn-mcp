# Step 01: Hello World - Notes

**Live MCP URL:** https://learn-mcp-step-01.muhammadmustafa.workers.dev/mcp

## How to Run, Test and Deploy

### Setup

```bash
cd step-01-hello-world
npm install
```

### Type-checking

```bash
npm run typecheck
```

This runs `wrangler types && tsc` to generate Worker types and type-check the code.

### Local Development

**Note:** `wrangler dev` failed on my Windows machine with a "write EOF" error. This appears to be a Wrangler issue on Windows, not a problem with the server code. If it works on your machine, run:

```bash
npm run dev
```

The server should start at `http://localhost:8787/mcp`

### Testing

**Since local dev failed, I tested the deployed server instead:**

1. **With the MCP Inspector:**
   - Go to https://inspector.mcp.run/
   - Connect to: `https://learn-mcp-step-01.muhammadmustafa.workers.dev/mcp`
   - List tools: You'll see `greet` and `get_time`
   - Call `greet` with `{ "name": "Muhammad" }`
   - Call `get_time` with `{ "timezone": "Asia/Karachi" }`

2. **In Claude:**
   - Add as custom connector under Customize → Connectors
   - Test prompt: "Please greet me by name. My name is Muhammad."
   - Claude calls the greet tool and responds with the greeting

### Deployment

```bash
npx wrangler login
npm run deploy
```

The deploy command outputs your Worker's URL. The MCP endpoint is at `/mcp`.

## Architecture

- **src/index.ts**: Worker entry point. Creates MCP handler once at module level, routes `/mcp` to the handler.
- **src/server.ts**: Factory function that builds a fresh `McpServer` for each request. No state is shared between requests.
- **src/tools/**: Each tool exports `name`, `config` (description + input schema), and `handler`.
- **Handler is stateless**: The `createMcpHandler` calls the factory on every request, so concurrent requests never share a `McpServer` instance.

## Key Dependencies

- `agents` (0.35.0): Cloudflare's package providing `createMcpHandler`
- `@modelcontextprotocol/server` (2.4.0): MCP SDK v2
- `zod` (4.6.7): Schema validation for tool inputs
- `wrangler` (4.171.0): Deploy to Cloudflare Workers

## What I Learned

(to be filled in)

## What Was Hard

(to be filled in)

## What I Will Learn Next

(to be filled in)
