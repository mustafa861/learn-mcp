# Step 01: Hello World - Notes

**Live MCP URL:** https://learn-mcp-step-01.muhammadmustafa07.workers.dev/mcp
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

**Note:** `wrangler dev` failed on my Windows machine with a "write EOF" error. The same error also happened with wrangler types, so I do not know the exact cause. If it works on your machine, run:

```bash
npm run dev
```

The server should start at `http://localhost:8787/mcp`

### Testing

**Since local dev failed, I tested the deployed server instead:**

1. **With the MCP Inspector:**
   I ran npx @modelcontextprotocol/inspector locally, added my deployed server as a Streamable HTTP server with the /mcp URL, listed the tools, and called greet (name: mustafa) and get_time (timezone: Asia/Karachi). Both worked.

2. **In Claude:**
   I added the server as a custom connector in Claude (Plus menu, Plugins, Add or manage plugins). Test prompt: 'Use the greet tool to greet Adnan.' Claude called greet and replied 'Hello, Adnan! Welcome to the MCP server.'

3. **ChatGPT:**
   I added the server as a custom MCP server in ChatGPT and called greet. The screenshot is chatgpt.png.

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

I learned how to build a small MCP server with two tools, deploy it to Cloudflare Workers, and test it with the MCP Inspector and in Claude and ChatGPT.

## What Was Hard

Local wrangler dev kept failing with "write EOF" on my Windows machine, and I once typed the wrong URL in the Inspector. I got past it by deploying directly and testing the live URL.

## What I Will Learn Next

I will learn TypeScript and SQL basics, then move on to Step 02 (tool design).
