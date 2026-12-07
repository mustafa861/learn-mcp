# Step 02: Designing Good Tools - Notes

**Live MCP URL:** [PASTE YOUR DEPLOYED URL HERE - should be https://learn-mcp-step-02.YOUR-SUBDOMAIN.workers.dev/mcp]

## How to Run, Test and Deploy

### Setup
```bash
cd step-02-tool-design
npm install
```

### Deploy
```bash
npm run deploy
```

The deploy command outputs your Worker's URL. The MCP endpoint is at `/mcp`.

## Architecture

- **Four well-designed tools**: `list_notes`, `get_note`, `create_note`, `delete_note`
- **Structured output**: Each tool returns both human-readable text and `structuredContent` matching its `outputSchema`
- **Proper annotations**: Read tools marked `readOnlyHint: true`, delete marked `destructiveHint: true`
- **Storage**: Notes persist in Workers KV namespace bound as `NOTES`
- **Bad example**: `manage-note-bad.ts` demonstrates poor design patterns (not registered)

## Key Dependencies

- `agents` (0.35.0): Cloudflare's package providing `createMcpHandler`
- `@modelcontextprotocol/server` (2.4.0): MCP SDK v2
- `zod` (4.6.7): Schema validation and output schemas
- `wrangler` (4.171.0): Deploy to Cloudflare Workers

## Testing

See `TESTING-PROMPTS.md` for five realistic test prompts.

Tested in:
- ✅ Claude (claude.ai / Claude Desktop)
- ✅ ChatGPT (custom MCP server)

## Reflection

**What I learned:**
[WRITE IN YOUR OWN WORDS: What did you learn about tool design, structured output, annotations, KV storage, etc.?]

**What was hard and how I got past it:**
[WRITE IN YOUR OWN WORDS: What challenges did you face? How did you overcome them? What would you do differently next time?]

**What I will learn next on my own:**
[WRITE IN YOUR OWN WORDS: What topics from this step do you want to explore deeper? What related skills will you study?]
