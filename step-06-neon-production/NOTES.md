# Step 06: Production Data Tools on Neon

## Notes

- Live URL: https://learn-mcp-step-06.muhammadmustafa07.workers.dev/mcp
- All 39 tests passed using `--no-file-parallelism`.
- Migration 0006 was applied on the step-06 Neon branch.
- The connector returned the company's recent orders in both Claude and ChatGPT.
- Hyperdrive metrics (last 24 hours): 16 queries, 0 errors.

## Planted bugs

- A policy with `WITH CHECK (true)` is caught by the policy metadata test (`connector-role.test.ts`: "has forced row-level security and tenant policies on every business table") and the tenant matrix test (`rls-matrix.test.ts`: "refuses every cross-company insert with a row-level security error").
- A query run outside `forTenant` is caught by the tenant matrix test (`rls-matrix.test.ts`), whose tool checks expect the acting company's own rows. The negative control is in `planted-bugs.test.ts`: "bug 2: a query outside forTenant hides the company's own rows from the matrix".
- A missing `org_id` is caught by the query-check test (`query-check.test.ts`: "finds org_id = $1 in every business query" and "catches a query whose org_id filter is missing").
