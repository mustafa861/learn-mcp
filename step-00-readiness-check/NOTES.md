# Step 00: Readiness Check - Results

## Tool Versions

Checked on: 2026-12-05

- **Node.js**: v24.23.0 ✅
- **npm**: 11.6.2 ✅
- **git**: 2.52.0.windows.1 ✅
- **Wrangler**: 4.171.0 ✅

All tools meet requirements. Node.js 24.23.0 is above the minimum required version 24.22.1.

## Readiness Check Results

| Check | Passed? | What I Read |
|-------|---------|-------------|
| 1. Git and GitHub | Yes: I forked, cloned, committed, tagged step-00-done and pushed myself in GitHub Desktop | AI explanation and practice in this chat; no book sections read yet. I understand the git and github commands. |
| 2. The Terminal | Yes | I ran node --version (v24.23.0), npm --version (11.6.2), git --version (2.52.0) and npx wrangler --version (4.171.0) myself in Command Prompt. I set STOCKROOM_ENV=dev, read it back with echo and got "dev". In a new Command Prompt window the echo did not show it. |
| 3. Reading TypeScript | Yes, after the concepts were explained to me (not a clean first-try pass) | I read the checkStock function and its concepts (zod schema, safeParse, await, res.ok). I still plan to read lessons 13.1 and 14.8 later. |
| 4. HTTP, JSON and APIs | Yes | I ran curl.exe -i https://api.github.com/repos/panaversity/learn-mcp myself. Status 200 OK, content-type application/json, default_branch "main". A missing repo would give 404. |
| 5. SQL basics | Understood after explanation; answer prepared with Claude's help; will retake on my own later | Will study: 19.2, 19.3 |
| 6. Keeping secrets safe | Practical done by me (found the .dev.vars lines in .gitignore); answers prepared with Claude's help; will retake the questions on my own later | - |
| 7. Working with Claude in a Claude project | Partial: I do not have Claude Desktop, so I did this in a Claude Code terminal session instead of a Claude app project. I turned off auto mode, added deny rules for git commit and git push with /permissions, and asked Claude which folders and permissions it can use; its answer matched my settings. I did not create a Claude app project. | - |

## Check 2 answer

A variable set with set lives only in the environment of that one terminal window. A new window starts a fresh process with its own environment, so it does not inherit the variable and it appears empty. To keep a variable permanently I would set it in my user environment variables (or use a .dev.vars file for the project).

## Check 3 answers

1. checkStock({ sku: "A-1", quantity: 2.5 }, url) returns { ok: false, message: "sku and a positive whole quantity are required" }. The schema requires a whole number (int()), so validation fails before any request is sent.
2. fetch returns a promise. await waits for the response before the next line uses it.
3. If the stock service answers 404, it returns { ok: false, message: "Stock service answered 404" }, because res.ok is false for any status outside 200 to 299.

## Check 5 answer (prepared with Claude's help)

The query returns one row: Karachi Foods | 500. WHERE removes order 12 (total 50) before grouping, so Lahore Traders has no orders left and does not appear. Karachi Foods' two orders, 300 and 200, add up to 500. orders.customer_id is a foreign key pointing at the primary key customers.id.

## Check 6 answers (prepared with Claude's help)

1. Locally the Worker reads NEON_URL from .dev.vars, which git ignores (I commit .dev.vars.example with placeholders instead).
2. In production it comes from a secret set with: wrangler secret put NEON_URL
3. If a real key was pushed to a public fork, rotate it first: make a new key and revoke the old one. Deleting the commit is not enough because the key may already have been copied.

## Next Steps

For the checks I didn't pass, I need to study these book sections from [The AI Agent Factory](https://agentfactory.panaversity.org/):

### Check 3: Reading TypeScript
- [13.1 You read, the agent writes](https://agentfactory.panaversity.org/building-ai-workers/programming-fundamentals/you-read-the-agent-writes/)
- [13.3 Values, types and variables](https://agentfactory.panaversity.org/building-ai-workers/programming-fundamentals/values-types-variables/)
- [13.6 Functions](https://agentfactory.panaversity.org/building-ai-workers/programming-fundamentals/functions/)
- [14.2 Types you write down](https://agentfactory.panaversity.org/building-ai-workers/structuring-programs/types-you-write-down/)
- [14.4 Data models and schemas](https://agentfactory.panaversity.org/building-ai-workers/structuring-programs/data-models-and-schemas/)
- [14.5 What a schema holds](https://agentfactory.panaversity.org/building-ai-workers/structuring-programs/schema-rules/)
- [14.8 Async and await](https://agentfactory.panaversity.org/building-ai-workers/structuring-programs/async-and-await/)
- [14.9 Reading SDK-shaped code](https://agentfactory.panaversity.org/building-ai-workers/structuring-programs/reading-sdk-code/)

Estimated study time: 6 to 10 hours

### Check 5: SQL basics
- [19.2 What are tables, rows and keys?](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/tables-rows-and-keys-from-zero/)
- [19.3 How do you read SQL an agent wrote?](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/reading-sql/)

Estimated study time: 2 to 3 hours

After studying these sections, I will retake the tests for Checks 3 and 5, then update this file.

## Reflection

- What I learned: I set up my fork, clone, Node 24 and permission rules in Claude Code, and did checks 2, 4 and the Check 6 practical myself.
- What was hard: I have not learned TypeScript or SQL yet, and I had to understand what Claude is told to do versus what it can technically do.
- What I will learn next: TypeScript and SQL basics (lessons 13.1, 14.8, 19.3), then retake checks 3 and 5 on my own.
