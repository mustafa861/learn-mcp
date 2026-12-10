# Step 03: Resources and Prompts - Notes

**Live MCP URL:** https://learn-mcp-step-03.muhammadmustafa07.workers.dev/mcp

## How to Run, Test and Deploy

### Setup
```bash
cd step-03-resources-and-prompts
npm install
```

### Type-check
```bash
npm run typecheck
```

### Local Development
```bash
npm run dev
```
Server runs at `http://localhost:8787/mcp`

### Deployment
```bash
npm run deploy
```
Deploys to Cloudflare Workers. The MCP endpoint is at `/mcp`.

## Architecture

### Three MCP Primitives
1. **Tools** (model-controlled): The model chooses when to call them
   - `list_notes`, `get_note`, `create_note`, `delete_note`
   
2. **Resources** (app/user-controlled): The host or user chooses to attach them
   - `note://{id}` - each note exposed as a resource template
   - Listed via `resources/list`, read via `resources/read`
   - List-changed notifications sent via `notify.resourcesChanged()` on create/delete

3. **Prompts** (user-controlled): The user picks from a menu
   - `summarize_notes` with optional `tag` argument
   - Returns messages that tell the model to use tools/resources

### Key Design Decisions
- **Tools vs Resources**: Notes are both tools (for programmatic access) AND resources (for user to attach in chat)
- **List-changed notifications**: When notes are created/deleted, `notify.resourcesChanged()` fires, but only reaches clients with open `subscriptions/listen` streams
- **Prompt vs Skill**: Prompts are rarely used today; skills (step 10) are the modern way to ship reusable procedures

## Testing

### In Claude (claude.ai / Claude Desktop)
1. Add as custom connector: Customize → Connectors → Add Custom Connector
2. URL: `https://learn-mcp-step-03.muhammadmustafa07.workers.dev/mcp`
3. **Attach a note as resource**: Click the attach menu (paperclip) → select a `note://{id}` resource
4. **Run prompt**: Type `/summarize_notes` in chat and fill in optional tag

### In ChatGPT
1. Settings → Custom MCP Servers → Add
2. URL: `https://learn-mcp-step-03.muhammadmustafa07.workers.dev/mcp`
3. Use `@` to reference the server in chat

### MCP Inspector
For clients that don't show resources/prompts:
1. Go to https://inspector.mcp.run/
2. Connect to the URL
3. Test `resources/list`, `resources/read`, `prompts/list`, `prompts/get`

## Reflection

## Reflection

- Learned: MCP has three primitives: tools (the model chooses), resources (the app or user attaches data) and prompts (the user picks). I published notes as note://{id} resources and added a summarize_notes prompt.
- Hard part: Claude did not show my notes in its attach menu because resources/list returned 0 items (I only had a template). I checked with the MCP Inspector, added a list callback, redeployed, and the notes then appeared under Files.
- Next: I will learn how skills served over MCP (step 10) replace prompts, and how to add sign-in so each user only sees their own notes (step 4).

## Feature Classification

| Feature | Primitive | Reason |
|---------|-----------|--------|
| Create note | Tool | Has side effects, model decides when |
| Delete note | Tool | Has side effects, model decides when |
| List notes | Tool | Model decides when to fetch |
| Get note by ID | Tool | Model decides which note to fetch |
| Read note by URI | Resource | User/app attaches specific note |
| Summarize notes | Prompt | User picks from menu to start workflow |