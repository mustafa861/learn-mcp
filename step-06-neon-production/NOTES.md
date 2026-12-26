https://learn-mcp-step-06.muhammadmustafa07.workers.dev/mcp

## What changed

- Business database access goes through Cloudflare Hyperdrive.
- The Worker uses a least-privilege connector role without BYPASSRLS.
- Row-level security is forced on every business table.
- `list_orders` supports filters and cursor pagination.
- `get_sales_summary` returns totals by month, product or customer.
- `create_order` validates input and writes in one transaction.
- A tenant data matrix test and a query check were added.

## How to run, test and deploy

Run these commands in `step-06-neon-production`:

- Run locally: `npm run dev`
- Test: `npm test -- --no-file-parallelism`
- Deploy: `npm run deploy`

Deploy uses `wrangler.toml` for the Worker `learn-mcp-step-06`.

## Test results

- All 39 tests passed using `--no-file-parallelism`.
- Migration 0006 was applied on the step-06 Neon branch.
- Hyperdrive metrics (last 24 hours, checked on 2026-12-26): 16 queries, 0 errors.
- Claude: paged through orders and created an order (`claude.png`, `claude-2.png`).
- The connector returned the company's recent orders in both Claude.

## Planted bugs

- A policy with `WITH CHECK (true)` is caught by the policy metadata test (`connector-role.test.ts`: "has forced row-level security and tenant policies on every business table") and the tenant matrix test (`rls-matrix.test.ts`: "refuses every cross-company insert with a row-level security error").
- A query run outside `forTenant` is caught by the tenant matrix test (`rls-matrix.test.ts`), whose tool checks expect the acting company's own rows. The negative control is in `planted-bugs.test.ts`: "bug 2: a query outside forTenant hides the company's own rows from the matrix".
- A missing `org_id` is caught by the query-check test (`query-check.test.ts`: "finds org_id = $1 in every business query" and "catches a query whose org_id filter is missing").

## Reflection

- What I learned: Row-level security in the database keeps each company's data apart, even if a query forgets its filter.
- What was hard and how I got past it: The seed script added 0 rows; I checked the database and found the data was already there.
- What I will learn next on my own: How to design a multi-tenant MCP server in step 07.
