import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import type { QueryResultRow } from "pg";
import { withDatabase, type DbClient } from "../src/db.js";
import type { Identity } from "../src/identity.js";
import {
  answerBusinessQuestion,
  compareDesigns,
  describeSchema,
  type SalesToolResult,
} from "../src/sales.js";
import { businessQuestionNames } from "../src/sales-questions.js";

const testDatabaseValue = (env as unknown as Record<string, unknown>).TEST_DATABASE_URL;
if (typeof testDatabaseValue !== "string" || testDatabaseValue.trim() === "") {
  throw new Error(
    "TEST_DATABASE_URL is required in the test environment. Add it to .dev.vars or the environment.",
  );
}
const testDatabaseUrl = testDatabaseValue.trim();
const testEnv = { DATABASE_URL: testDatabaseUrl } as Env;

const runId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const prefix = `test_step05_${runId}`;
const demoOrg = `${prefix}_demo`;
const tenantA = `${prefix}_tenant_a`;
const tenantB = `${prefix}_tenant_b`;
const constraintOrg = `${prefix}_constraints`;
const priceOrg = `${prefix}_price`;
const emptyOrg = `${prefix}_empty`;
const trackedOrgIds = [demoOrg, tenantA, tenantB, constraintOrg, priceOrg, emptyOrg];

type SchemaStructured = {
  tableCount: number;
  tables: Array<{
    schema: string;
    name: string;
    columns: Array<{ name: string; type: string; nullable: boolean }>;
    constraints: Array<{ name: string; type: string; definition: string }>;
  }>;
};

type AnswerStructured = {
  question: string;
  rowCount: number;
  rows: Array<Record<string, unknown>>;
};

type CompareStructured = {
  question: string;
  flatDemoRowsMissing: boolean;
  flatRows: Array<Record<string, unknown>>;
  normalizedRows: Array<Record<string, unknown>>;
  summary: {
    flatRows: number;
    normalizedItems: number;
    flatRevenue: string;
    normalizedRevenue: string;
    revenueDifference: string;
    multiProductRows: number;
    customersWithMultipleCities: number;
  };
  cityConflicts: Array<{ customer_email: string; cities: string }>;
  anomalies: string[];
};

type SchemaCountsRow = QueryResultRow & {
  flat_sales: number;
  sales_1nf: number;
  demo_order_items: number;
  demo_orders: number;
  demo_customers: number;
  demo_products: number;
  demo_categories: number;
};

function identityFor(orgId: string): Identity {
  return { userId: "user_test_step05", orgId, role: "member" };
}

function structuredContent<T>(result: SalesToolResult): T {
  expect(result.isError).toBeUndefined();
  expect(result.structuredContent).toBeDefined();
  return result.structuredContent as T;
}

async function withTransaction(work: (client: DbClient) => Promise<void>): Promise<void> {
  await withDatabase(testEnv, async (client) => {
    await client.query("BEGIN");
    try {
      await work(client);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    }
  });
}

async function expectDatabaseError(
  expectedCode: string,
  work: () => Promise<unknown>,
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

async function copyDemoData(orgId: string): Promise<void> {
  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO categories (org_id, category_id, name)
       SELECT $1, category_id, name
       FROM categories
       WHERE org_id = $2`,
      [orgId, "org_demo"],
    );
    await client.query(
      `INSERT INTO products (org_id, product_id, name, category_id, list_price)
       SELECT $1, product_id, name, category_id, list_price
       FROM products
       WHERE org_id = $2`,
      [orgId, "org_demo"],
    );
    await client.query(
      `INSERT INTO customers (org_id, customer_id, name, email, city)
       SELECT $1, customer_id, name, email, city
       FROM customers
       WHERE org_id = $2`,
      [orgId, "org_demo"],
    );
    await client.query(
      `INSERT INTO orders (org_id, order_id, customer_id, order_date)
       SELECT $1, order_id, customer_id, order_date
       FROM orders
       WHERE org_id = $2`,
      [orgId, "org_demo"],
    );
    await client.query(
      `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
       SELECT $1, order_id, product_id, quantity, unit_price
       FROM order_items
       WHERE org_id = $2`,
      [orgId, "org_demo"],
    );
  });
}

async function seedSmallTenant(
  orgId: string,
  orderDate: string,
  quantity: number,
  unitPrice: string,
  listPrice = "50.00",
): Promise<void> {
  await withTransaction(async (client) => {
    await client.query(
      "INSERT INTO categories (org_id, category_id, name) VALUES ($1, 'CAT-TEST', 'Test Category')",
      [orgId],
    );
    await client.query(
      `INSERT INTO products (org_id, product_id, name, category_id, list_price)
       VALUES ($1, 'PROD-TEST', 'Test Product', 'CAT-TEST', $2)`,
      [orgId, listPrice],
    );
    await client.query(
      `INSERT INTO customers (org_id, customer_id, name, email, city)
       VALUES ($1, 'CUST-TEST', 'Test Customer', 'test@example.com', 'Lahore')`,
      [orgId],
    );
    await client.query(
      `INSERT INTO orders (org_id, order_id, customer_id, order_date)
       VALUES ($1, 'ORD-TEST', 'CUST-TEST', $2)`,
      [orgId, orderDate],
    );
    await client.query(
      `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
       VALUES ($1, 'ORD-TEST', 'PROD-TEST', $2, $3)`,
      [orgId, quantity, unitPrice],
    );
  });
}

async function readPricePair(): Promise<{ list_price: string; unit_price: string }> {
  return withDatabase(testEnv, async (client) => {
    const result = await client.query<{ list_price: string; unit_price: string }>(
      `SELECT products.list_price::text AS list_price,
              order_items.unit_price::text AS unit_price
       FROM order_items
       JOIN products
         ON products.org_id = order_items.org_id
        AND products.product_id = order_items.product_id
       WHERE order_items.org_id = $1
         AND order_items.order_id = 'ORD-TEST'
         AND order_items.product_id = 'PROD-TEST'`,
      [priceOrg],
    );
    return result.rows[0];
  });
}

beforeAll(async () => {
  await copyDemoData(demoOrg);
  await seedSmallTenant(tenantA, "2025-01-15", 2, "10.00");
  await seedSmallTenant(tenantB, "2025-02-20", 5, "99.00");
  await withTransaction(async (client) => {
    await client.query(
      "INSERT INTO categories (org_id, category_id, name) VALUES ($1, 'CAT-ONLY-B', 'Only Tenant B')",
      [tenantB],
    );
    await client.query(
      `INSERT INTO customers (org_id, customer_id, name, email, city)
       VALUES ($1, 'CUST-ONLY-B', 'Only Tenant B', 'only-b@example.com', 'Karachi')`,
      [tenantB],
    );
  });
  await seedSmallTenant(constraintOrg, "2025-03-01", 1, "10.00");
  await seedSmallTenant(priceOrg, "2025-04-01", 2, "12.34", "99.99");
});

afterAll(async () => {
  await withTransaction(async (client) => {
    await client.query("DELETE FROM order_items WHERE org_id = ANY($1::text[])", [trackedOrgIds]);
    await client.query("DELETE FROM orders WHERE org_id = ANY($1::text[])", [trackedOrgIds]);
    await client.query("DELETE FROM products WHERE org_id = ANY($1::text[])", [trackedOrgIds]);
    await client.query("DELETE FROM categories WHERE org_id = ANY($1::text[])", [trackedOrgIds]);
    await client.query("DELETE FROM customers WHERE org_id = ANY($1::text[])", [trackedOrgIds]);
  });
});

describe("schema, migrations, and constraints", () => {
  it("applies all four migrations and keeps the demo counts", async () => {
    const versions = await withDatabase(testEnv, async (client) => {
      const result = await client.query<{ version: string }>(
        "SELECT version FROM schema_migrations ORDER BY version",
      );
      return result.rows.map((row) => row.version);
    });

    expect(versions).toEqual(
      expect.arrayContaining([
        "0001_create_flat_sales.sql",
        "0002_first_normal_form.sql",
        "0003_second_normal_form.sql",
        "0004_third_normal_form.sql",
      ]),
    );

    const counts = await withDatabase(testEnv, async (client) => {
      const result = await client.query<SchemaCountsRow>(`
        SELECT
          (SELECT COUNT(*)::int FROM staging.flat_sales) AS flat_sales,
          (SELECT COUNT(*)::int FROM staging.sales_1nf) AS sales_1nf,
          (SELECT COUNT(*)::int FROM order_items WHERE org_id = 'org_demo') AS demo_order_items,
          (SELECT COUNT(*)::int FROM orders WHERE org_id = 'org_demo') AS demo_orders,
          (SELECT COUNT(*)::int FROM customers WHERE org_id = 'org_demo') AS demo_customers,
          (SELECT COUNT(*)::int FROM products WHERE org_id = 'org_demo') AS demo_products,
          (SELECT COUNT(*)::int FROM categories WHERE org_id = 'org_demo') AS demo_categories
      `);
      return result.rows[0];
    });

    expect(counts).toMatchObject({
      flat_sales: 60,
      sales_1nf: 64,
      demo_order_items: 64,
      demo_orders: 60,
      demo_customers: 12,
      demo_products: 20,
      demo_categories: 6,
    });
  });

  it("describes tables, keys, and checks without sample rows", async () => {
    const result = await describeSchema(testEnv, identityFor(demoOrg));
    const data = structuredContent<SchemaStructured>(result);
    const tableNames = data.tables.map((table) => `${table.schema}.${table.name}`);

    expect(tableNames).toEqual(
      expect.arrayContaining([
        "public.categories",
        "public.customers",
        "public.products",
        "public.orders",
        "public.order_items",
        "staging.flat_sales",
        "staging.sales_1nf",
        "staging.orders_2nf",
        "staging.products_2nf",
        "staging.order_items_2nf",
      ]),
    );
    expect(tableNames).not.toContain("public.schema_migrations");
    expect(tableNames).not.toContain("staging.schema_migrations");
    expect(data.tableCount).toBe(data.tables.length);

    const orderItems = data.tables.find(
      (table) => table.schema === "public" && table.name === "order_items",
    );
    expect(orderItems).toBeDefined();
    expect(orderItems?.columns.map((column) => column.name)).toEqual([
      "org_id",
      "order_id",
      "product_id",
      "quantity",
      "unit_price",
    ]);
    const constraintTypes = orderItems?.constraints.map((constraint) => constraint.type) ?? [];
    expect(constraintTypes).toContain("primary_key");
    expect(constraintTypes).toContain("foreign_key");
    expect(constraintTypes).toContain("check");

    const text = result.content[0]?.text ?? "";
    expect(text).not.toContain("ORD-2025-001");
    expect(JSON.stringify(data)).not.toContain("ORD-2025-001");
  });

  it("enforces checks, unique keys, and composite tenant foreign keys", async () => {
    await expectDatabaseError("23514", () =>
      withDatabase(testEnv, (client) =>
        client.query(
          "INSERT INTO categories (org_id, category_id, name) VALUES ($1, 'CAT-BAD', '')",
          [constraintOrg],
        ),
      ),
    );
    await expectDatabaseError("23514", () =>
      withDatabase(testEnv, (client) =>
        client.query(
          `INSERT INTO customers (org_id, customer_id, name, email, city)
           VALUES ($1, 'CUST-BAD', 'Bad Email', 'not-an-email', 'Lahore')`,
          [constraintOrg],
        ),
      ),
    );
    await expectDatabaseError("23514", () =>
      withDatabase(testEnv, (client) =>
        client.query(
          `INSERT INTO products (org_id, product_id, name, category_id, list_price)
           VALUES ($1, 'PROD-BAD', 'Negative Price', 'CAT-TEST', -0.01)`,
          [constraintOrg],
        ),
      ),
    );
    await expectDatabaseError("23514", () =>
      withDatabase(testEnv, (client) =>
        client.query(
          `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
           VALUES ($1, 'ORD-TEST', 'PROD-TEST', 0, 5.00)`,
          [constraintOrg],
        ),
      ),
    );
    await expectDatabaseError("23503", () =>
      withDatabase(testEnv, (client) =>
        client.query(
          `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
           VALUES ($1, 'ORD-MISSING', 'PROD-TEST', 1, 5.00)`,
          [constraintOrg],
        ),
      ),
    );
    await expectDatabaseError("23505", () =>
      withDatabase(testEnv, (client) =>
        client.query(
          `INSERT INTO customers (org_id, customer_id, name, email, city)
           VALUES ($1, 'CUST-DUP', 'Duplicate Email', 'test@example.com', 'Karachi')`,
          [constraintOrg],
        ),
      ),
    );
    await expectDatabaseError("23503", () =>
      withDatabase(testEnv, (client) =>
        client.query(
          `INSERT INTO products (org_id, product_id, name, category_id, list_price)
           VALUES ($1, 'PROD-CROSS', 'Cross Tenant', 'CAT-ONLY-B', 10.00)`,
          [tenantA],
        ),
      ),
    );
    await expectDatabaseError("23503", () =>
      withDatabase(testEnv, (client) =>
        client.query(
          `INSERT INTO orders (org_id, order_id, customer_id, order_date)
           VALUES ($1, 'ORD-CROSS', 'CUST-ONLY-B', DATE '2025-05-01')`,
          [tenantA],
        ),
      ),
    );
  });
});

describe("pricing", () => {
  it("keeps the sale price on order_items when the catalog price changes", async () => {
    expect(await readPricePair()).toEqual({
      list_price: "99.99",
      unit_price: "12.34",
    });

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE products
         SET list_price = $2
         WHERE org_id = $1 AND product_id = 'PROD-TEST'`,
        [priceOrg, "120.00"],
      );
    });

    expect(await readPricePair()).toEqual({
      list_price: "120.00",
      unit_price: "12.34",
    });
  });
});

describe("sales tools", () => {
  it("answers only for the caller's company and allows the same IDs in different companies", async () => {
    const resultA = await answerBusinessQuestion(
      testEnv,
      identityFor(tenantA),
      "monthly_revenue",
    );
    const dataA = structuredContent<AnswerStructured>(resultA);
    expect(dataA.rowCount).toBe(1);
    expect(dataA.rows[0]).toMatchObject({ month: "2025-01", orders: 1 });
    expect(Number(dataA.rows[0]?.revenue)).toBe(20);

    const resultB = await answerBusinessQuestion(
      testEnv,
      identityFor(tenantB),
      "monthly_revenue",
    );
    const dataB = structuredContent<AnswerStructured>(resultB);
    expect(dataB.rowCount).toBe(1);
    expect(dataB.rows[0]).toMatchObject({ month: "2025-02", orders: 1 });
    expect(Number(dataB.rows[0]?.revenue)).toBe(495);

    const sameOrderIds = await withDatabase(testEnv, async (client) => {
      const result = await client.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM orders
         WHERE org_id = ANY($1::text[]) AND order_id = 'ORD-TEST'`,
        [[tenantA, tenantB]],
      );
      return result.rows[0]?.count;
    });
    expect(sameOrderIds).toBe(2);
  });

  it("answers all ten fixed questions for the demo company", async () => {
    for (const question of businessQuestionNames) {
      const result = await answerBusinessQuestion(testEnv, identityFor(demoOrg), question);
      const data = structuredContent<AnswerStructured>(result);
      expect(data.question, question).toBe(question);
      expect(data.rowCount, question).toBeGreaterThan(0);
      expect(data.rows.length, question).toBe(data.rowCount);
    }
  });

  it("compares flat and normalized designs and reports the design anomalies", async () => {
    const result = await compareDesigns(testEnv, identityFor(demoOrg), "monthly_revenue");
    const data = structuredContent<CompareStructured>(result);

    expect(data.flatDemoRowsMissing).toBe(false);
    expect(data.flatRows).toHaveLength(12);
    expect(data.normalizedRows).toHaveLength(12);
    expect(data.summary.flatRows).toBe(60);
    expect(data.summary.normalizedItems).toBe(64);
    expect(data.summary.multiProductRows).toBe(4);
    expect(data.summary.customersWithMultipleCities).toBe(1);
    expect(Number(data.summary.revenueDifference)).not.toBe(0);
    expect(data.cityConflicts).toHaveLength(1);
    expect(data.cityConflicts[0]?.customer_email).toBe("buying@bluebird.example");
    expect(data.anomalies.join("\n")).toContain("several products in one cell");
  });

  it("explains missing flat demo rows and keeps comparisons scoped to the company", async () => {
    const emptyResult = await compareDesigns(
      testEnv,
      identityFor(emptyOrg),
      "monthly_revenue",
    );
    const emptyData = structuredContent<CompareStructured>(emptyResult);
    expect(emptyData.flatDemoRowsMissing).toBe(true);
    expect(emptyData.flatRows).toEqual([]);
    const emptyText = emptyResult.content[0]?.text ?? "";
    expect(emptyText).toContain("This company has no flat demo rows");
    expect(emptyText).toContain("Run the seed script");

    const scopedResult = await compareDesigns(
      testEnv,
      identityFor(tenantA),
      "monthly_revenue",
    );
    const scopedData = structuredContent<CompareStructured>(scopedResult);
    expect(scopedData.flatDemoRowsMissing).toBe(true);
    expect(scopedData.flatRows).toEqual([]);
    expect(scopedData.normalizedRows).toHaveLength(1);
  });

  it("returns a recoverable error when the database URL is missing", async () => {
    const result = await describeSchema({} as Env, identityFor(demoOrg));
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toBe(
      "Could not describe the schema: Database connection is not configured.",
    );
  });
});
