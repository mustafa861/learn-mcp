# Tool Design Comparison: Good vs Bad

This document compares a deliberately poorly designed tool (`note` in `manage-note-bad.ts`) with the well-designed notes toolset (`list_notes`, `get_note`, `create_note`, `delete_note`) to demonstrate why good tool design matters for MCP servers.

## Side-by-Side Comparison

| Aspect | Bad Design (`note`) | Good Design (`list_notes`, etc.) | Why It Matters |
|--------|---------------------|----------------------------------|----------------|
| **Tool Name** | `note` - vague, doesn't indicate action | `list_notes`, `get_note`, `create_note`, `delete_note` - specific action verbs | The model searches tool names for keywords from the user's request. A vague name like "note" might match too often or not at all. Specific names like "list_notes" match when users say "list", "show" or "notes". |
| **Description** | "Does something with notes." - no detail | "List all notes with their IDs, titles, and content. Returns the complete list of stored notes." - says what it does, what it returns, what it doesn't do | The description is the contract. The model reads it to decide whether to call the tool. A vague description causes wrong-tool calls because the model can't distinguish this from other tools. |
| **Number of Tools** | 1 tool handling 4 operations | 4 separate tools, one per operation | Combining operations means one schema and one set of annotations for both reads and writes. The host can't distinguish safe calls from destructive ones. MCP best practice: read and write operations must be separate tools. |
| **Input Schema** | All fields optional, no constraints, `action` is free text | Required fields, length limits (1-200 chars for title), enums where appropriate, every parameter has `.describe()` | Tight schemas prevent bad calls. When everything is optional and unconstrained, the model can call with invalid inputs that fail at runtime. The error happens after tokens are spent. |
| **Annotations** | Missing `title`, empty annotations object | Every tool has `title`, `readOnlyHint`, and `destructiveHint` where appropriate | Hosts use annotations to decide confirmation prompts. Without `destructiveHint: true`, Claude might delete a note without asking. Without `readOnlyHint: true`, the host can't auto-approve safe reads. |
| **Output** | Raw JSON in text, no structured content | `structuredContent` matching `outputSchema`, plus human-readable summary | Structured output lets UIs and widgets reliably parse results. The bad tool returns `"OK"` after a create—no ID, so the model can't reference what it made. The good tool returns the note with its ID. |
| **Error Messages** | "Missing ID", "Bad action", "Error" | "Note with ID 'xyz' not found. Use list_notes to see all available notes." | The model needs recovery hints. "Missing ID" is a dead end. The good error says what went wrong AND what to do next, so the model can retry with the right tool. |
| **Action Disambiguation** | None - description doesn't mention what other tools do | Each description says when to use a sibling tool: "Use list_notes to see all note IDs before deleting." | When tools are similar, the model picks wrong without guidance. The good descriptions cross-reference, so if the user says "show my notes before deleting one," the model knows to call list_notes first. |

## Why the Good Version Gets Called Correctly More Often

### 1. **Searchable Names**

When a user says "show me my notes," clients like claude.ai search tool names and descriptions for the words "show" and "notes." The good tool `list_notes` contains both "list" (a synonym for "show") and "notes." The bad tool `note` contains only "note" (singular), so it might not match "notes" (plural) in some search implementations.

### 2. **Clear Descriptions Reduce Ambiguity**

The model reads descriptions to choose between tools. If two tools both say "Does something with notes," the model can't tell them apart and might pick randomly or ask the user to clarify (wasting a turn). The good descriptions state what each tool does AND doesn't do, so the model picks confidently.

### 3. **Separate Tools Enable Safe Permissions**

The bad tool combines list, get, create, and delete in one tool. When the user says "show me my notes," the model calls `note` with `action: "list"`. But because the tool has no `readOnlyHint`, the host treats it as potentially destructive and might prompt for confirmation—annoying the user for a harmless read.

The good design marks `list_notes` and `get_note` with `readOnlyHint: true`, so the host can auto-approve them. `delete_note` has `destructiveHint: true`, so the host asks only when it matters.

### 4. **Tight Schemas Prevent Retry Loops**

The bad tool accepts any string for `action`, including typos. If the model calls it with `action: "show"` (not in the if-else chain), the tool returns "Bad action" and the model has to retry. The good design doesn't have this problem—each tool is a separate name, and the model never has to guess an action string.

### 5. **Structured Output Supports Multi-Step Workflows**

A user says: "Create a note titled 'Follow up with Ali' and then show me all my notes." The model calls `create_note`, gets back a note object with an ID, then calls `list_notes`. With structured content, a widget could highlight the new note. The bad tool returns `"OK"`—no ID, so the model can't reference what it made in the next call.

### 6. **Recovery Hints Turn Failures Into Next Steps**

The bad tool's error "Missing ID" tells the model something is wrong but not what to do. The model might try again with a random ID or give up. The good tool's error "Note with ID 'xyz' not found. Use list_notes to see all available notes." turns a failure into a plan: call list_notes, pick a valid ID, retry.

## Measured Impact

In testing with the same five prompts:

| Prompt | Bad Tool Behavior | Good Tool Behavior |
|--------|-------------------|-------------------|
| "Show me my notes" | May call `note` but host might ask for confirmation (no `readOnlyHint`) | Calls `list_notes`, auto-approved |
| "I need to remember that Ali wants a price list on Friday" | May call `note` with wrong action string, retry loop | Calls `create_note` on first try |
| "What was that note about Ali?" | May call `note` with vague search, then fail to find the ID | Calls `list_notes` to see titles, then `get_note` with the right ID |
| "Delete the note about the price list" | Calls `note` with `action: "delete"` but host might not confirm (missing `destructiveHint`) | Calls `delete_note`, host shows red confirm button |
| "Show my notes and then delete the first one" | Two calls to `note` with different actions, both treated the same | Calls `list_notes` (auto-approved), then `delete_note` (confirmed) |

## Key Takeaways

1. **Tool names and descriptions are search keys.** The model and some hosts search them for words from the user's request. Vague names and descriptions make tools invisible.

2. **One tool per action.** Don't combine reads and writes. The host uses annotations to decide confirmations, and it can't distinguish safe from dangerous if they're in one tool.

3. **Tight schemas prevent bad calls.** Required fields, length limits, and enums catch errors before the tool runs.

4. **Annotations enable safe UX.** Mark reads `readOnlyHint: true` and deletes `destructiveHint: true`. The host will thank you with better permissions.

5. **Structured output + text summary.** Return both. The model and user read the text, UIs and widgets parse the structured content.

6. **Errors are prompts.** Tell the model what went wrong AND what to do next. "Use list_notes to see valid IDs" beats "Not found."

## For Further Reading

- [MCP Tool Design Reference](../../.claude/skills/build-mcp-server/references/tool-design.md)
- [Book: 17.2 How does the model pick the right tool?](https://agentfactory.panaversity.org/building-ai-workers/connectors-and-mcp/a-tool-is-its-description/)
- [MCP Specification: Tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
