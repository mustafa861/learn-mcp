# Stockroom Multi-Tenancy Decision Record

Status: proposed decision record for step 07. Cross-tenant test results are not recorded yet; the suite has not been run for this document.

## Decision

- **Most companies (shared tier):** one shared Neon database and schema with **forced row-level security (RLS)** on every business table, reached through one shared Hyperdrive config.
- **Enterprise tier:** a **dedicated Neon database** (its own Neon project where independent compute, PITR, backup schedule or region is required) reached through its own Hyperdrive config.
- **Not chosen:** schema per tenant.
- **Rule:** start every company on the shared tier. Move one company to enterprise only for a written reason: a contract, a dedicated database or backup schedule, data residency/regional compliance, its own update window, or measured load that would slow other tenants.

## Comparing the three isolation models

| Dimension | Shared schema + RLS | Schema per tenant | Database / Neon project per tenant |
| --- | --- | --- | --- |
| Isolation | PostgreSQL enforces `org_id = current_setting('app.tenant_id', true)` on every row with `USING` and `WITH CHECK`, forced for all roles. A forgotten filter fails closed. Keys must include `org_id` so unique checks cannot reveal another tenant's IDs. | Each tenant has its own tables, so a query does not filter by `org_id`; isolation depends on the connection's active schema (`search_path`). A connection pointed at the wrong schema reads the wrong tenant. | Strongest wall: separate database, connection string, compute and catalog. The application must still choose the database from the verified token, never from tool input. |
| Cost | Lowest per company: rows in existing tables, one database and one Hyperdrive config. | Middle: one copy of every table per tenant; little operational saving over many databases. | Highest: one database/project and Hyperdrive config per tenant; Neon scale-to-zero and API automation keep idle projects cheap, but each adds a bill and management work. |
| Migrations | One migration file runs once on the shared database. | Same migration must run once per schema; thousands of schemas bloat the catalog and migrations are easy to miss. | Same numbered migration must run on every tenant database. Needs one script that finds all databases and records schema version, or tenants drift and tools fail. |
| Noisy neighbours | Shared compute means one heavy report can slow everyone. Handle with per-company rate limits; move a persistently heavy tenant to the dedicated tier. | Still shares one database's compute, so a heavy tenant can still slow others; it adds isolation of tables, not CPU. | Dedicated Neon compute isolates CPU and memory; a spike for one tenant does not slow others, and an inactive project scales to zero. |
| Backups and PITR | One database backup/PITR covers all tenants. Restoring can affect every tenant; single-tenant export must run through RLS as the connector role, and deletion must be verified row by row. | Backup/PITR is still project-wide, not per tenant. Dropping one schema is simple, but restore is all-or-nothing. | Independent PITR, backup and restore per tenant; a restore or deletion affects one tenant only. Neon's guide recommends one project per customer for this reason. |
| Compliance and data region | Contractual and logical isolation in one region; export and deletion are application procedures run under RLS. | Shared project makes regional or contractual separation hard to prove; dropping a schema is clean deletion. | Easiest to satisfy: separate database/project, own region, own backup retention and audit boundary. |

Neon's multitenancy guide recommends a project per customer for full data isolation, independent PITR, regional compliance and compute isolation, while noting shared schema is the common starting point. We take the hybrid: shared schema first because most Stockroom customers are small distributors, dedicated Neon projects for enterprise customers whose contract justifies the cost. We avoid schema-per-tenant because it adds migration and catalog costs without compute isolation or independent PITR.

For the dedicated tier, the same numbered migrations and RLS policies stay in place as defence in depth; tools never know which tier they use because the tenant router chooses the database.

## ⚠️ Step 06 shared-resource warning

Step 07 currently shares its Neon database and Hyperdrive config with step 06: `step-07-multi-tenancy/cloudflare.config.ts` uses the same `HYPERDRIVE` ID as `step-06-neon-production/wrangler.toml`, and the git-ignored `.dev.vars` points `DATABASE_URL`/`DATABASE_URL_DIRECT` at the step 06 Neon branch.

Before adding any step 07 migration or running `db:migrate` / `db:seed`, separate resources:

1. Create the step 07 Neon branch from step 06's branch (per **Copying a step** in `AGENTS.md`) and create a **new** Hyperdrive config for it with query caching off.
2. Point step 07's git-ignored `.dev.vars` at the step 07 branch and update step 07's `cloudflare.config.ts` to the new Hyperdrive ID. Never edit step 06 files or change its bindings.
3. Do not run `scripts/migrate.mjs` or `scripts/seed.mjs` with the current `.dev.vars`: they would alter or seed the database step 06 is still using.
4. Do not edit applied migrations `0001`–`0006` (checksums are enforced). Add new numbered migrations only after the branch split.
5. Planned step 07 changes that could break step 06 if run on the shared database: adding the `tenants` table and company settings, changing RLS policies/roles/grants, altering staging tables, or running the "all tenant databases" migration script while step 06's branch is still reachable from its registry. Exclude step 06 from the tenant registry and migration targets.
6. The existing code still uses the single `env.HYPERDRIVE` binding in `src/db.ts`; until the tenant router and new bindings land, every call would still use the shared config.

## Tenant context contract

One `ctx = { orgId, userId, role, tier, requestId? }` is resolved once per `/mcp` request from the verified token's `org_id` and `sub`, a fresh membership/role lookup in the auth database, and the tenant registry. It is never read from tool input, headers, resource URIs, or model text. Removed members and demoted admins lose access on the next request. Background work carries `TenantEnvelope { orgId, userId, requestId }` and re-checks membership and role before consequential writes.

## Where this server touches company data

| Surface | Current touchpoint | Tenant-context plan |
| --- | --- | --- |
| Auth/control plane (D1) | `src/auth.ts`, `src/index.ts`, `src/pages.ts`: Better Auth organizations, members, users, sessions, OAuth; company picker at consent; membership/role lookup on every `/mcp` request. | Company is chosen at consent, checked against membership, sealed in the token as `org_id`. Keep D1 for auth data only. Every request resolves fresh `role`/membership; tools cannot accept `org_id` or `user_id`. Planned `tenants` registry supplies `tier` and database binding. |
| Business database (Neon) | `src/db.ts` (`withDatabase`, `forTenant`) and `src/sales.ts`; tables `categories`, `customers`, `products`, `orders`, `order_items`, plus `staging.*` comparison tables. | Route through tenant router: shared tier uses shared Hyperdrive with transaction-local `set_config('app.tenant_id', $1, true)` and explicit `org_id` parameter in every query; enterprise tier uses its own Hyperdrive config. `staging.flat_sales` has no `org_id` and no RLS; keep filtering through `orders.org_id` or add tenant scoping before relying on it. |
| `describe_schema` | Reads catalog metadata for `public` and `staging` inside `forTenant`. | Receive `ctx`; route to the tenant's database; remains read-only and returns no rows. |
| `answer_business_question` | Runs fixed normalized SQL with `identity.orgId` inside `forTenant`. | Receive `ctx`; route by tier; keep explicit `org_id` parameter and RLS. |
| `list_orders` | Paginated query scoped by `identity.orgId` inside `forTenant`; cursor currently encodes only date/order ID. | Receive `ctx`; route by tier; bind the cursor to `orgId` and `userId` (sealed/verified) so a page handle from another company or person is refused. |
| `get_sales_summary` | Normalized SQL with `identity.orgId` inside `forTenant`. | Receive `ctx`; route by tier; keep explicit filter and RLS. |
| `create_order` | Transactional inserts into `orders`/`order_items` using `identity.orgId` inside `forTenant`. | Receive `ctx`; route by tier; keep transaction-local tenant setting, explicit `org_id`, and composite `(org_id, ...)` keys. |
| `compare_designs` | Flat and normalized comparison queries; `staging.flat_sales` is matched through `orders.org_id`. | Receive `ctx`; route by tier; keep the `orders` filter; on shared tier treat the staging table as a known RLS gap to close or retire. |
| `list_company_members` | Admin-only; reads D1 `member`/`user` where `organizationId = identity.orgId`; checks role from `identity`. | Use fresh `ctx` role; keep `organizationId` filter from `ctx.orgId`; return generic errors instead of raw error messages. |
| Planned `list_my_companies` | Not built. Lists companies for the signed-in user without switching tokens. | Query D1 by `ctx.userId` only; tell the user to reconnect and pick another company. |
| Planned `get_company_settings` / `update_company_settings` | Not built. Settings row in Neon; KV cache `org:<orgId>:settings`. | Use `ctx`; `get` reads through tenant router/RLS; `update` requires current admin/owner role from `ctx`, writes in tenant transaction, then clears the tenant KV key. |
| Planned `invite_member` / `remove_member` | Not built. Better Auth organization operations. | Require current admin/owner role from `ctx`; write through Better Auth adapter with `organizationId = ctx.orgId`; removed members fail on next request. Invitation accepted only by a signed-in user whose verified email matches; server sends no email. |
| Resources | None registered in `src/server.ts` today. | When added: resolve `ctx` once per request and pass it into every resource handler; never derive tenant from the URI alone; verify any looked-up row belongs to `ctx.orgId`; use `cacheScope: "private"` for caller-dependent results. Add cross-tenant URI tests. |
| Prompts | None registered in `src/server.ts` today. | When added: resolve `ctx` in the handler; serve only static/shared prompt text or text built for `ctx`; never include another tenant's data or accept a company ID argument; mark caller-dependent results private. |
| Workers KV | Not bound or used in step 07 yet. | Bind a step 07-owned namespace. Keys always built with `tenantKey(ctx, ...)`, e.g. `org:<orgId>:settings`; user-specific entries add `userId`; on cache miss load through tenant router; on update delete/invalidate the key. Never use an unscoped fallback key. |
| Logs and observability | `observability.enabled` is on, but no structured tool logs exist. `safeMessage` hides DB errors; `list_company_members` currently returns raw error text. | Log `orgId`, `userId`, tool/route, outcome and duration only; never tokens, inputs, SQL, rows, connection strings or secrets. Refused-before-auth requests have no tenant to log. Replace raw error messages with safe generic ones. Use OpenTelemetry when logging/tracing is added. |
| Later stores (helpers only) | Durable Objects, queues, Workflows, tasks and events are not in this server yet. | Use `tenantObjectName(ctx)` and `TenantEnvelope` for every object name, message, run, task and event; re-check membership/role in background handlers before writes. |

## References

- [Neon: multitenancy](https://neon.com/docs/guides/multitenancy)
- [Book 18.9](https://agentfactory.panaversity.org/building-ai-workers/securing-connectors/what-a-tenant-is/), [18.10](https://agentfactory.panaversity.org/building-ai-workers/securing-connectors/where-the-tenant-comes-from/), [18.12](https://agentfactory.panaversity.org/building-ai-workers/securing-connectors/what-else-carries-the-company/)
- [Book 19.7](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/three-ways-to-keep-data-apart/), [19.9](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/one-company-per-transaction/), [19.10](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/where-the-guarantee-stops/), [19.11](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/each-companys-own-rules-and-data/)
- [PostgreSQL row security policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
