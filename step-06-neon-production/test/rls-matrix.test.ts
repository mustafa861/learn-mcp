import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { forTenant } from "../src/db.js";
import type { Identity } from "../src/identity.js";
import {
  answerBusinessQuestion,
  compareDesigns,
  createOrder,
  describeSchema,
  getSalesSummary,
  listOrders,
  type CreateOrderInput,
  type SalesToolResult,
} from "../src/sales.js";
import { businessQuestionNames } from "../src/sales-questions.js";
import {
  testEnv,
  withConnectorClient,
  withConnectorTenant,
  type TestClient,
} from "./support.js";
import {
  cleanupTenant,
  seedIsolationTenant,
  type IsolationTenant,
} from "./tenant-fixtures.js";

const runId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const prefix = `test_step06_matrix_${runId}`;
const actorOrg = `${prefix}_a`;
const otherOrg = `${prefix}_b`;

let actor: IsolationTenant;
let other: IsolationTenant;

const businessTables = [
  "categories",
  "customers",
  "products",
  "orders",
  "order_items",
] as const;

type ListOrdersStructured = {
  filters: {
    fromDate: string | null;
    toDate: string | null;
    customerId: string | null;
    productId: string | null;
  };
  rowCount: number;
  nextCursor: string | null;
  rows: Array<Record<string, unknown>>;
};

type SummaryStructured = {
  groupBy: string;
  rowCount: number;
  rows: Array<Record<string, unknown>>;
};

type AnswerStructured = {
  question: string;
  rowCount: number;
  rows: Array<Record<string, unknown>>;
};

type CompareStructured = {
  flatDemoRowsMissing: boolean;
  flatRows: Array<Record<string, unknown>>;
  normalizedRows: Array<Record<string, unknown>>;
};

type CreateOrderStructured = {
  order: {
    order_id: string;
    order_date: string;
    customer_id: string;
    customer_name: string;
    item_count: number;
    units: number;
    total: string;
    items: Array<{
      product_id: string;
      product_name: string;
      quantity: number;
      unit_price: string;
      line_total: string;
    }>;
  };
};

type KeyedTableCheck = {
  table: string;
  updateSql: string;
  deleteSql: string;
  params: (tenant: IsolationTenant) => string[];
};

function identityFor(orgId: string): Identity {
  return { userId: "user_test_step06", orgId, role: "member" };
}

function structuredContent<T>(result: SalesToolResult): T {
  expect(result.isError, result.content[0]?.text).toBeUndefined();
  expect(result.structuredContent).toBeDefined();
  return result.structuredContent as T;
}

function otherTenantMarkers(): string[] {
  return [
    other.orgId,
    other.label,
    other.label.toLowerCase(),
    other.categoryId,
    other.categoryName,
    other.product1Id,
    other.product1Name,
    other.product2Id,
    other.product2Name,
    other.customerId,
    other.customerName,
    other.email,
    other.city,
    other.orderId,
  ];
}

function expectNoOtherTenantData(result: unknown): void {
  const serialized = JSON.stringify(result);
  for (const marker of otherTenantMarkers()) {
    expect(serialized, `leaked marker ${marker}`).not.toContain(marker);
  }
}

function expectNoOtherTenantDataExceptEchoedFilters(
  result: SalesToolResult,
): void {
  if (!result.structuredContent) {
    expectNoOtherTenantData(result);
    return;
  }
  const { filters: _filters, ...otherStructuredContent } =
    result.structuredContent;
  expectNoOtherTenantData({
    ...result,
    structuredContent: otherStructuredContent,
  });
}

async function expectDatabaseErrorCode(
  work: () => Promise<unknown>,
  expectedCode: string,
): Promise<void> {
  try {
    await work();
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? (error as { code?: unknown }).code
        : undefined;
    expect(code).toBe(expectedCode);
    return;
  }
  throw new Error(`Expected PostgreSQL error code ${expectedCode}.`);
}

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

describe("row-level security data matrix", () => {
  it("runs the connector matrix as the non-bypassing connector role", async () => {
    const role = await withConnectorClient(async (client) => {
      const result = await client.query<{
        current_user: string;
        rolbypassrls: boolean;
      }>(
        `SELECT current_user, rolbypassrls
         FROM pg_roles
         WHERE rolname = current_user`,
      );
      return result.rows[0];
    });

    expect(role).toEqual({
      current_user: "learn_mcp_connector",
      rolbypassrls: false,
    });
  });

  it("sees only the acting company's rows in every business table", async () => {
    await withConnectorTenant(
      actor.orgId,
      async (client) => {
        for (const table of businessTables) {
          const visibleOrgs = await client.query<{ org_id: string }>(
            `SELECT DISTINCT org_id FROM ${table} ORDER BY org_id`,
          );
          expect(visibleOrgs.rows.map((row) => row.org_id), table).toEqual([
            actor.orgId,
          ]);

          const ownCount = await client.query<{ count: number }>(
            `SELECT COUNT(*)::int AS count FROM ${table}`,
          );
          expect(ownCount.rows[0]?.count ?? 0, table).toBeGreaterThan(0);

          const otherCount = await client.query<{ count: number }>(
            `SELECT COUNT(*)::int AS count FROM ${table} WHERE org_id = $1`,
            [other.orgId],
          );
          expect(otherCount.rows[0]?.count ?? 0, table).toBe(0);
        }
      },
      { readOnly: true },
    );
  });

  it("cannot update or delete another company's rows in any business table", async () => {
    const checks: KeyedTableCheck[] = [
      {
        table: "categories",
        updateSql: `UPDATE categories SET name = 'matrix tampered'
                    WHERE org_id = $1 AND category_id = $2`,
        deleteSql: "DELETE FROM categories WHERE org_id = $1 AND category_id = $2",
        params: (tenant) => [other.orgId, tenant.categoryId],
      },
      {
        table: "customers",
        updateSql: `UPDATE customers SET city = 'matrix tampered'
                    WHERE org_id = $1 AND customer_id = $2`,
        deleteSql: "DELETE FROM customers WHERE org_id = $1 AND customer_id = $2",
        params: (tenant) => [other.orgId, tenant.customerId],
      },
      {
        table: "products",
        updateSql: `UPDATE products SET list_price = 999.00
                    WHERE org_id = $1 AND product_id = $2`,
        deleteSql: "DELETE FROM products WHERE org_id = $1 AND product_id = $2",
        params: (tenant) => [other.orgId, tenant.product1Id],
      },
      {
        table: "orders",
        updateSql: `UPDATE orders SET order_date = DATE '2030-01-01'
                    WHERE org_id = $1 AND order_id = $2`,
        deleteSql: "DELETE FROM orders WHERE org_id = $1 AND order_id = $2",
        params: (tenant) => [other.orgId, tenant.orderId],
      },
      {
        table: "order_items",
        updateSql: `UPDATE order_items SET quantity = 99
                    WHERE org_id = $1 AND order_id = $2 AND product_id = $3`,
        deleteSql: `DELETE FROM order_items
                    WHERE org_id = $1 AND order_id = $2 AND product_id = $3`,
        params: (tenant) => [
          other.orgId,
          tenant.orderId,
          tenant.product1Id,
        ],
      },
    ];

    await withConnectorTenant(actor.orgId, async (client) => {
      for (const check of checks) {
        const params = check.params(other);
        const updated = await client.query(check.updateSql, params);
        expect(updated.rowCount, `update ${check.table}`).toBe(0);
        const deleted = await client.query(check.deleteSql, params);
        expect(deleted.rowCount, `delete ${check.table}`).toBe(0);
      }
    });
  });

  it("refuses every cross-company insert with a row-level security error", async () => {
    const insertions: Array<{
      table: string;
      sql: string;
      params: unknown[];
    }> = [
      {
        table: "categories",
        sql: `INSERT INTO categories (org_id, category_id, name)
              VALUES ($1, $2, 'Forbidden Category')`,
        params: [other.orgId, "FORBIDDEN-CAT"],
      },
      {
        table: "customers",
        sql: `INSERT INTO customers (org_id, customer_id, name, email, city)
              VALUES ($1, $2, 'Forbidden Customer', 'forbidden@example.com', 'Nowhere')`,
        params: [other.orgId, "FORBIDDEN-CUST"],
      },
      {
        table: "products",
        sql: `INSERT INTO products (org_id, product_id, name, category_id, list_price)
              VALUES ($1, $2, 'Forbidden Product', $3, 1.00)`,
        params: [other.orgId, "FORBIDDEN-PROD", other.categoryId],
      },
      {
        table: "orders",
        sql: `INSERT INTO orders (org_id, order_id, customer_id, order_date)
              VALUES ($1, $2, $3, DATE '2025-08-01')`,
        params: [other.orgId, "FORBIDDEN-ORDER", other.customerId],
      },
      {
        table: "order_items",
        sql: `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
              VALUES ($1, $2, $3, 1, 1.00)`,
        params: [other.orgId, other.orderId, other.product2Id],
      },
    ];

    for (const insertion of insertions) {
      await expectDatabaseErrorCode(
        () =>
          withConnectorTenant(actor.orgId, (client) =>
            client.query(insertion.sql, insertion.params),
          ),
        "42501",
      );
    }
  });

  it("fails closed when no company is set", async () => {
    await withConnectorTenant(null, async (client) => {
      for (const table of businessTables) {
        const result = await client.query<{ count: number }>(
          `SELECT COUNT(*)::int AS count FROM ${table}`,
        );
        expect(result.rows[0]?.count ?? 0, table).toBe(0);
      }
    }, { readOnly: true });

    await expectDatabaseErrorCode(
      () =>
        withConnectorTenant(null, (client) =>
          client.query(
            `INSERT INTO categories (org_id, category_id, name)
             VALUES ($1, 'NO-TENANT-CAT', 'No Tenant')`,
            [actor.orgId],
          ),
        ),
      "42501",
    );

    await expect(
      forTenant(testEnv, { orgId: "" }, async () => "never"),
    ).rejects.toThrow("Tenant context is required.");
  });
});

describe("row-level security tool matrix", () => {
  it("leaks no other company's data through describe_schema", async () => {
    const result = await describeSchema(testEnv, identityFor(actor.orgId));
    const data = structuredContent<{ tableCount: number }>(result);
    expect(data.tableCount).toBeGreaterThan(0);
    expectNoOtherTenantData(result);
  });

  it("lists only the acting company's orders and filters out another company's IDs", async () => {
    const result = await listOrders(testEnv, identityFor(actor.orgId), {
      limit: 100,
    });
    const data = structuredContent<ListOrdersStructured>(result);
    expect(data.rowCount).toBe(1);
    expect(data.rows[0]).toMatchObject({
      order_id: actor.orderId,
      customer_id: actor.customerId,
      customer_name: actor.customerName,
      customer_city: actor.city,
      item_count: 1,
      units: actor.quantity,
    });
    expect(Number(data.rows[0]?.revenue)).toBe(actor.revenue);
    expectNoOtherTenantData(result);

    const filtered = await listOrders(testEnv, identityFor(actor.orgId), {
      customerId: other.customerId,
      productId: other.product1Id,
    });
    const filteredData = structuredContent<ListOrdersStructured>(filtered);
    expect(filteredData.rowCount).toBe(0);
    expect(filteredData.rows).toEqual([]);
    expect(filteredData.nextCursor).toBeNull();
    expect(filteredData.filters).toEqual({
      fromDate: null,
      toDate: null,
      customerId: other.customerId,
      productId: other.product1Id,
    });
    expectNoOtherTenantDataExceptEchoedFilters(filtered);
  });

  it("summarizes only the acting company's sales for every grouping", async () => {
    for (const groupBy of ["month", "product", "customer"] as const) {
      const result = await getSalesSummary(
        testEnv,
        identityFor(actor.orgId),
        { groupBy },
      );
      const data = structuredContent<SummaryStructured>(result);
      expect(data.groupBy).toBe(groupBy);
      expect(data.rowCount, groupBy).toBeGreaterThan(0);
      expectNoOtherTenantData(result);
    }

    const byMonth = await getSalesSummary(testEnv, identityFor(actor.orgId), {
      groupBy: "month",
    });
    const monthData = structuredContent<SummaryStructured>(byMonth);
    expect(monthData.rows[0]).toMatchObject({
      month: actor.orderDate.slice(0, 7),
      orders: 1,
    });
    expect(Number(monthData.rows[0]?.revenue)).toBe(actor.revenue);
  });

  it("answers every business question from the acting company's rows only", async () => {
    for (const question of businessQuestionNames) {
      const result = await answerBusinessQuestion(
        testEnv,
        identityFor(actor.orgId),
        question,
      );
      const data = structuredContent<AnswerStructured>(result);
      expect(data.question, question).toBe(question);
      expect(data.rowCount, question).toBeGreaterThan(0);
      expectNoOtherTenantData(result);
    }
  });

  it("compares only the acting company's normalized rows", async () => {
    const result = await compareDesigns(
      testEnv,
      identityFor(actor.orgId),
      "monthly_revenue",
    );
    const data = structuredContent<CompareStructured>(result);
    expect(data.flatDemoRowsMissing).toBe(true);
    expect(data.flatRows).toEqual([]);
    expect(data.normalizedRows.length).toBeGreaterThan(0);
    expectNoOtherTenantData(result);
  });

  it("uses the caller's company for create_order and hides other companies' customers and products", async () => {
    const missingCustomerId = "MISSING-CUSTOMER-MATRIX";
    const missingCustomer = await createOrder(
      testEnv,
      identityFor(actor.orgId),
      {
        orderId: "MISSING-CUSTOMER-ORDER",
        customerId: missingCustomerId,
        orderDate: "2025-08-01",
        items: [{ productId: actor.product1Id, quantity: 1 }],
      },
    );
    const foreignCustomer = await createOrder(
      testEnv,
      identityFor(actor.orgId),
      {
        orderId: "FOREIGN-CUSTOMER-ORDER",
        customerId: other.customerId,
        orderDate: "2025-08-01",
        items: [{ productId: actor.product1Id, quantity: 1 }],
      },
    );
    expect(missingCustomer.isError).toBe(true);
    expect(foreignCustomer.isError).toBe(true);
    const missingCustomerText = missingCustomer.content[0]?.text ?? "";
    const foreignCustomerText = foreignCustomer.content[0]?.text ?? "";
    expect(foreignCustomerText).toBe(
      missingCustomerText.replace(missingCustomerId, other.customerId),
    );
    expect(foreignCustomerText).not.toContain(other.customerName);

    const missingProductId = "MISSING-PRODUCT-MATRIX";
    const missingProduct = await createOrder(
      testEnv,
      identityFor(actor.orgId),
      {
        orderId: "MISSING-PRODUCT-ORDER",
        customerId: actor.customerId,
        orderDate: "2025-08-01",
        items: [
          { productId: actor.product1Id, quantity: 1 },
          { productId: missingProductId, quantity: 1 },
        ],
      },
    );
    const foreignProduct = await createOrder(
      testEnv,
      identityFor(actor.orgId),
      {
        orderId: "FOREIGN-PRODUCT-ORDER",
        customerId: actor.customerId,
        orderDate: "2025-08-01",
        items: [
          { productId: actor.product1Id, quantity: 1 },
          { productId: other.product1Id, quantity: 1 },
        ],
      },
    );
    expect(missingProduct.isError).toBe(true);
    expect(foreignProduct.isError).toBe(true);
    const missingProductText = missingProduct.content[0]?.text ?? "";
    const foreignProductText = foreignProduct.content[0]?.text ?? "";
    expect(foreignProductText).toBe(
      missingProductText.replace(missingProductId, other.product1Id),
    );
    expect(foreignProductText).not.toContain(other.product1Name);

    const spoofedInput: CreateOrderInput & { orgId: string } = {
      orderId: "ALPHA-ORD-NEW",
      customerId: actor.customerId,
      orderDate: "2025-08-01",
      items: [{ productId: actor.product1Id, quantity: 1 }],
      orgId: other.orgId,
    };
    const createdResult = await createOrder(
      testEnv,
      identityFor(actor.orgId),
      spoofedInput,
    );
    const created = structuredContent<CreateOrderStructured>(createdResult);
    expect(created.order).toMatchObject({
      order_id: "ALPHA-ORD-NEW",
      customer_id: actor.customerId,
      customer_name: actor.customerName,
      item_count: 1,
      units: 1,
      total: "10.00",
    });
    expectNoOtherTenantData(createdResult);

    const actorList = structuredContent<ListOrdersStructured>(
      await listOrders(testEnv, identityFor(actor.orgId), { limit: 100 }),
    );
    expect(actorList.rows.map((row) => row.order_id)).toContain("ALPHA-ORD-NEW");
    expect(actorList.rowCount).toBe(2);

    const otherList = structuredContent<ListOrdersStructured>(
      await listOrders(testEnv, identityFor(other.orgId), { limit: 100 }),
    );
    expect(otherList.rows.map((row) => row.order_id)).toEqual([other.orderId]);
    expect(otherList.rowCount).toBe(1);
  });
});
