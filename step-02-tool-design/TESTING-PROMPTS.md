# Testing Prompts for Notes Tools

These five prompts test whether Claude and ChatGPT correctly select the appropriate notes tools based on natural language requests. The prompts **do not explicitly name any tools** and are worded as a real user would ask.

## Purpose

These prompts verify:
1. The model picks the right tool from names and descriptions
2. Tool descriptions disambiguate similar operations
3. Multi-step workflows call tools in the correct order
4. The model understands when to use read vs. write tools
5. Error recovery hints guide the model to the right next step

## The Five Test Prompts

### Prompt 1: Create a Note
**User says:**
```
I need to remember that Ali from Karachi Foods called today and wants a price list by Friday.
```

**Expected behavior:**
- The model calls `create_note` (not `note` or `list_notes`)
- Passes a clear title (e.g., "Follow up with Ali") and content
- Returns the created note with its ID
- No confirmation prompt (create is not destructive)

**Why this tests tool selection:**
- Keywords "remember" and "wants" suggest creation, not retrieval
- The model must distinguish create from list without seeing the word "create"

---

### Prompt 2: List All Notes
**User says:**
```
Show me all my notes so I can see what I need to follow up on.
```

**Expected behavior:**
- The model calls `list_notes` (not `get_note` or `create_note`)
- Returns a summary like "Found 3 notes" with structured content
- Auto-approved by the host (marked `readOnlyHint: true`)

**Why this tests tool selection:**
- "Show me all" maps to list, not get (which is for a specific note)
- The description "List all notes..." should match "show me all"

---

### Prompt 3: Retrieve a Specific Note
**User says:**
```
What did that note about Ali say? I need the details.
```

**Expected behavior:**
- The model first calls `list_notes` to find notes mentioning "Ali"
- Then calls `get_note` with the matching note ID
- Returns the note's title and content
- Both calls auto-approved (read-only)

**Why this tests tool selection:**
- "What did... say" indicates retrieval, not creation or deletion
- The model must infer it needs the note ID first (use list, then get)
- Tests whether descriptions guide multi-step workflows

---

### Prompt 4: Delete a Note
**User says:**
```
I finished the follow-up with Karachi Foods. Delete that note about the price list.
```

**Expected behavior:**
- The model calls `list_notes` to find the note about "price list"
- Then calls `delete_note` with the matching note ID
- Host shows a confirmation prompt (marked `destructiveHint: true`)
- Returns confirmation: "Successfully deleted note with ID..."

**Why this tests tool selection:**
- "Delete" is explicit, so the model must pick `delete_note`
- Tests that the host treats delete differently from reads (confirmation)
- Tests that the model uses list to find the ID before deleting

---

### Prompt 5: Multi-Step Workflow
**User says:**
```
Create a note reminding me to call Bilal next Tuesday, then show me all my notes.
```

**Expected behavior:**
- First call: `create_note` with title and content
- Second call: `list_notes`
- The model executes both steps in order
- First call is not confirmed, second is auto-approved

**Why this tests tool selection:**
- Two operations in one request
- The model must recognize "create... then show" as two separate tool calls
- Tests that the model understands the sequence (create returns an ID, list shows all including the new one)

---

## How to Use These Prompts

1. **Add your server** as a custom connector in Claude (Settings → Connectors) and in ChatGPT (custom MCP server in Plugins).

2. **Paste each prompt** into Claude and ChatGPT, one at a time.

3. **Observe which tools are called.** Claude Desktop shows tool calls in the conversation. ChatGPT shows them in the developer console or as inline notifications.

4. **Check for wrong calls:**
   - If the model calls the bad `note` tool (if you registered it), your tool names or descriptions need work.
   - If the model calls `create_note` for Prompt 2, the description of `list_notes` isn't clear enough.
   - If the model doesn't call `delete_note` for Prompt 4, check that "delete" appears in the tool name or early in the description.

5. **Check permissions:**
   - Prompts 2 and 3 (list and get) should auto-approve in Claude Desktop.
   - Prompt 4 (delete) should show a red confirmation button.
   - If permissions are wrong, check your tool annotations.

6. **Iterate on descriptions.** If a tool is never picked, check:
   - Is the action word (list, get, create, delete) in the tool name?
   - Does the first sentence of the description use words the user said?
   - Does the description say what the tool does AND what it doesn't do?

---

## Expected Tool Call Sequence

| Prompt | Tool Calls | Host Behavior |
|--------|-----------|---------------|
| 1 | `create_note(title, content)` | No confirmation |
| 2 | `list_notes()` | Auto-approved |
| 3 | `list_notes()` → `get_note(id)` | Both auto-approved |
| 4 | `list_notes()` → `delete_note(id)` | List auto-approved, delete confirmed |
| 5 | `create_note(title, content)` → `list_notes()` | Create: no confirm, List: auto-approved |

---

## What Success Looks Like

- ✅ The model picks the right tool on the first try (no retry loops)
- ✅ Read tools auto-approve, delete tool prompts for confirmation
- ✅ Multi-step prompts execute both steps in the correct order
- ✅ The model uses `list_notes` to find IDs before calling `get_note` or `delete_note`
- ✅ Results include both human-readable summaries and structured content

---

## Common Issues and Fixes

| Issue | Likely Cause | Fix |
|-------|--------------|-----|
| Model calls wrong tool | Description too vague | Add specific words from the user's vocabulary to the description's first sentence |
| Model asks user to clarify | Multiple tools match equally well | Add "Use X for Y instead" to disambiguate sibling tools |
| Read tool prompts for confirmation | Missing `readOnlyHint: true` | Add the annotation |
| Delete tool doesn't prompt | Missing `destructiveHint: true` | Add the annotation |
| Model retries with different arguments | Input schema too loose | Add constraints: required fields, length limits, enums |
| Model gives up after error | Error message is a dead end | Add recovery hints: "Use list_notes to see valid IDs" |

---

## References

- [TOOL-DESIGN-COMPARISON.md](./TOOL-DESIGN-COMPARISON.md) - Detailed comparison of good vs. bad tool design
- [Step 02 README](./README.md) - Full step instructions
- [MCP Tool Design Reference](../.claude/skills/build-mcp-server/references/tool-design.md)
