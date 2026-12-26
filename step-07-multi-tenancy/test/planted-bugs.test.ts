import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findQueriesWithoutOrgFilter } from "./query-check.js";
import { isTenantPolicyExpression } from "./rls-checks.js";
import { withConnectorTenant } from "./support.js";
import {
  cleanupTenant,
  seedIsolationTenant,
  type IsolationTenant,
} from "./tenant-fixtures.js";

const runId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const prefix = `test_step06_planted_${runId}`;
const actorOrg = `${prefix}_a`;
const otherOrg = `${prefix}_b`;

let actor: IsolationTenant;
let other: IsolationTenant;

beforeAll(async () => {
  actor = await seedIsolationTenant({
    orgId: actorOrg,
    label: "Alpha",
    orderDate: "2025-06-15",
    quantity: 2,
    unitPrice: "10.00",
  });
  other = await seedIsolationTenant({
    orgId: otherOrg,
    label: "Bravo",
    orderDate: "2025-07-20",
    quantity: 3,
    unitPrice: "10.00",
  });
});

afterAll(async () => {
  await cleanupTenant(actorOrg);
  await cleanupTenant(otherOrg);
});

describe("planted bug negative controls", () => {
  it("bug 1: the policy metadata check rejects WITH CHECK (true)", () => {
    expect(isTenantPolicyExpression("true")).toBe(false);
    expect(
      isTenantPolicyExpression(
        "(org_id = current_setting('app.tenant_id'::text, true))",
      ),
    ).toBe(true);
  });

  it("bug 2: a query outside forTenant hides the company's own rows from the matrix", async () => {
    const outsideForTenant = await withConnectorTenant(
      null,
      async (client) => {
        const result = await client.query<{ order_id: string }>(
          "SELECT order_id FROM orders WHERE org_id = $1",
          [actor.orgId],
        );
        return result.rows;
      },
      { readOnly: true },
    );
    expect(outsideForTenant).toEqual([]);

    const insideForTenant = await withConnectorTenant(
      actor.orgId,
      async (client) => {
        const result = await client.query<{ order_id: string }>(
          "SELECT order_id FROM orders WHERE org_id = $1",
          [actor.orgId],
        );
        return result.rows;
      },
      { readOnly: true },
    );
    expect(insideForTenant).toEqual([{ order_id: actor.orderId }]);
  });

  it("bug 3: RLS hides the other company even when the query has no org_id filter", async () => {
    const unscopedSql = "SELECT org_id, order_id FROM orders";
    const rows = await withConnectorTenant(
      actor.orgId,
      async (client) => {
        const result = await client.query<{ org_id: string; order_id: string }>(
          unscopedSql,
        );
        return result.rows;
      },
      { readOnly: true },
    );

    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.org_id === actor.orgId)).toBe(true);
    expect(rows.map((row) => row.order_id)).not.toContain(other.orderId);
    expect(rows.map((row) => row.order_id)).toContain(actor.orderId);

    expect(
      findQueriesWithoutOrgFilter([{ name: "buggy tool query", sql: unscopedSql }]),
    ).toEqual([{ name: "buggy tool query", sql: unscopedSql }]);
  });
});
