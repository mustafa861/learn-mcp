import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { QueryResultRow } from "pg";
import type { Identity } from "../src/identity.js";
import {
  answerBusinessQuestion,
  compareDesigns,
  createOrder,
  createOrderInput,
  describeSchema,
  getSalesSummary,
  listOrders,
  listOrdersInput,
  salesSummaryInput,
  type CreateOrderInput,
  type SalesToolResult,
} from "../src/sales.js";
import { businessQuestionNames } from "../src/sales-questions.js";
import {
  setTenant,
  testEnv,
  withOwnerClient,
  withOwnerTenant,
  type TestClient,
} from "./support.js";

const runId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const prefix = `test_step06_${runId}`;
const demoOrg = `${prefix}_demo`;
const tenantA = `${prefix}_tenant_a`;
const tenantB = `${prefix}_tenant_b`;
const constraintOrg = `${prefix}_constraints`;
const priceOrg = `${prefix}_price`;
const ordersOrg = `${prefix}_orders`;
const writeOrg = `${prefix}_write`;
const foreignOrg = `${prefix}_foreign`;
const emptyOrg = `${prefix}_empty`;
const trackedOrgIds = [
  demoOrg,
  tenantA,
  tenantB,
  constraintOrg,
  priceOrg,
  ordersOrg,
  writeOrg,
  foreignOrg,
  emptyOrg,
];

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

type ListOrdersStructured = {
  limit: number;
  rowCount: number;
  hasMore: boolean;
  nextCursor: string | null;
  rows: Array<{
    order_id: string;
    order_date: string;
    customer_id: string;
    customer_name: string;
    customer_city: string;
    item_count: number;
    units: number;
    revenue: string;
  }>;
};

type SalesSummaryStructured = {
  groupBy: string;
  rowCount: number;
  rows: Array<Record<string, unknown>>;
};

type CreateOrderStructured = {
  order: {
    order_id: string;
    order_date: string;
    customer_id: string;
    customer_name: string;
    items: Array<{
      product_id: string;
      product_name: string;
      quantity: number;
      unit_price: string;
      line_total: string;
    }>;
    item_count: number;
    units: number;
    total: string;
  };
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
  return { userId: "user_test_step06", orgId, role: "member" };
}

function structuredContent<T>(result: SalesToolResult): T {
  expect(result.isError).toBeUndefined();
  expect(result.structuredContent).toBeDefined();
  return result.structuredContent as T;
}

async function withTransaction(
  orgId: string,
  work: (client: TestClient) => Promise<void>,
): Promise<void> {
  await withOwnerTenant(orgId, work);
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
  await withOwnerClient(async (client) => {
    await client.query("BEGIN");
    try {
      await setTenant(client, "org_demo");
      const categories = await client.query<{ category_id: string; name: string }>(
        `SELECT category_id, name
         FROM categories
         WHERE org_id = 'org_demo'
         ORDER BY category_id`,
      );
      const products = await client.query<{
        product_id: string;
        name: string;
        category_id: string;
        list_price: string;
      }>(
        `SELECT product_id, name, category_id, list_price::text AS list_price
         FROM products
         WHERE org_id = 'org_demo'
         ORDER BY product_id`,
      );
      const customers = await client.query<{
        customer_id: string;
        name: string;
        email: string;
        city: string;
      }>(
        `SELECT customer_id, name, email, city
         FROM customers
         WHERE org_id = 'org_demo'
         ORDER BY customer_id`,
      );
      const orders = await client.query<{
        order_id: string;
        customer_id: string;
        order_date: string;
      }>(
        `SELECT order_id, customer_id, order_date::text AS order_date
         FROM orders
         WHERE org_id = 'org_demo'
         ORDER BY order_id`,
      );
      const orderItems = await client.query<{
        order_id: string;
        product_id: string;
        quantity: number;
        unit_price: string;
      }>(
        `SELECT order_id, product_id, quantity, unit_price::text AS unit_price
         FROM order_items
         WHERE org_id = 'org_demo'
         ORDER BY order_id, product_id`,
      );

      await setTenant(client, orgId);
      await client.query(
        `INSERT INTO categories (org_id, category_id, name)
         SELECT $1::text, source.category_id, source.name
         FROM unnest($2::text[], $3::text[]) AS source(category_id, name)
         ON CONFLICT DO NOTHING`,
        [
          orgId,
          categories.rows.map((row) => row.category_id),
          categories.rows.map((row) => row.name),
        ],
      );
      await client.query(
        `INSERT INTO products (org_id, product_id, name, category_id, list_price)
         SELECT $1::text, source.product_id, source.name, source.category_id, source.list_price
         FROM unnest($2::text[], $3::text[], $4::text[], $5::numeric[])
           AS source(product_id, name, category_id, list_price)
         ON CONFLICT DO NOTHING`,
        [
          orgId,
          products.rows.map((row) => row.product_id),
          products.rows.map((row) => row.name),
          products.rows.map((row) => row.category_id),
          products.rows.map((row) => row.list_price),
        ],
      );
      await client.query(
        `INSERT INTO customers (org_id, customer_id, name, email, city)
         SELECT $1::text, source.customer_id, source.name, source.email, source.city
         FROM unnest($2::text[], $3::text[], $4::text[], $5::text[])
           AS source(customer_id, name, email, city)
         ON CONFLICT DO NOTHING`,
        [
          orgId,
          customers.rows.map((row) => row.customer_id),
          customers.rows.map((row) => row.name),
          customers.rows.map((row) => row.email),
          customers.rows.map((row) => row.city),
        ],
      );
      await client.query(
        `INSERT INTO orders (org_id, order_id, customer_id, order_date)
         SELECT $1::text, source.order_id, source.customer_id, source.order_date
         FROM unnest($2::text[], $3::text[], $4::date[])
           AS source(order_id, customer_id, order_date)
         ON CONFLICT DO NOTHING`,
        [
          orgId,
          orders.rows.map((row) => row.order_id),
          orders.rows.map((row) => row.customer_id),
          orders.rows.map((row) => row.order_date),
        ],
      );
      await client.query(
        `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
         SELECT $1::text, source.order_id, source.product_id, source.quantity, source.unit_price
         FROM unnest($2::text[], $3::text[], $4::int[], $5::numeric[])
           AS source(order_id, product_id, quantity, unit_price)
         ON CONFLICT DO NOTHING`,
        [
          orgId,
          orderItems.rows.map((row) => row.order_id),
          orderItems.rows.map((row) => row.product_id),
          orderItems.rows.map((row) => row.quantity),
          orderItems.rows.map((row) => row.unit_price),
        ],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    }
  });
}

async function seedSmallTenant(
  orgId: string,
  orderDate: string,
  quantity: number,
  unitPrice: string,
  listPrice = "50.00",
): Promise<void> {
  await withTransaction(orgId, async (client) => {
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

async function seedOrdersTenant(orgId: string): Promise<void> {
  await withTransaction(orgId, async (client) => {
    await client.query(
      `INSERT INTO categories (org_id, category_id, name)
       VALUES
         ($1, 'CAT-A', 'Category A'),
         ($1, 'CAT-B', 'Category B')`,
      [orgId],
    );
    await client.query(
      `INSERT INTO products (org_id, product_id, name, category_id, list_price)
       VALUES
         ($1, 'P1', 'Widget', 'CAT-A', 10.00),
         ($1, 'P2', 'Gadget', 'CAT-B', 5.00),
         ($1, 'P3', 'Gizmo', 'CAT-A', 7.00)`,
      [orgId],
    );
    await client.query(
      `INSERT INTO customers (org_id, customer_id, name, email, city)
       VALUES
         ($1, 'C1', 'Alice', 'alice@example.com', 'Lahore'),
         ($1, 'C2', 'Bob', 'bob@example.com', 'Karachi'),
         ($1, 'C3', 'Carol', 'carol@example.com', 'Multan')`,
      [orgId],
    );
    await client.query(
      `INSERT INTO orders (org_id, order_id, customer_id, order_date)
       VALUES
         ($1, 'O-1', 'C1', DATE '2025-01-10'),
         ($1, 'O-2', 'C2', DATE '2025-01-20'),
         ($1, 'O-3', 'C1', DATE '2025-02-05'),
         ($1, 'O-4', 'C3', DATE '2025-02-05'),
         ($1, 'O-5', 'C1', DATE '2025-03-15'),
         ($1, 'O-6', 'C2', DATE '2025-04-01')`,
      [orgId],
    );
    await client.query(
      `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
       VALUES
         ($1, 'O-1', 'P1', 2, 10.00),
         ($1, 'O-1', 'P2', 1, 5.00),
         ($1, 'O-2', 'P1', 1, 10.00),
         ($1, 'O-3', 'P3', 3, 7.00),
         ($1, 'O-4', 'P2', 2, 5.00),
         ($1, 'O-5', 'P1', 4, 10.00),
         ($1, 'O-6', 'P2', 1, 5.00)`,
      [orgId],
    );
  });
}

async function seedForeignTenant(orgId: string): Promise<void> {
  await withTransaction(orgId, async (client) => {
    await client.query(
      "INSERT INTO categories (org_id, category_id, name) VALUES ($1, 'CAT-FOREIGN', 'Foreign Category')",
      [orgId],
    );
    await client.query(
      `INSERT INTO products (org_id, product_id, name, category_id, list_price)
       VALUES ($1, 'PROD-FOREIGN', 'Foreign Product', 'CAT-FOREIGN', 99.00)`,
      [orgId],
    );
    await client.query(
      `INSERT INTO customers (org_id, customer_id, name, email, city)
       VALUES ($1, 'CUST-FOREIGN', 'Foreign Customer', 'foreign@example.com', 'Islamabad')`,
      [orgId],
    );
  });
}

async function readOrderState(
  orgId: string,
  orderId: string,
): Promise<{ orders: number; items: number }> {
  return withOwnerTenant(orgId, async (client) => {
    const orders = await client.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM orders
       WHERE org_id = $1 AND order_id = $2`,
      [orgId, orderId],
    );
    const items = await client.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM order_items
       WHERE org_id = $1 AND order_id = $2`,
      [orgId, orderId],
    );
    return {
      orders: orders.rows[0]?.count ?? 0,
      items: items.rows[0]?.count ?? 0,
    };
  });
}

async function readPricePair(): Promise<{ list_price: string; unit_price: string }> {
  return withOwnerTenant(priceOrg, async (client) => {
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
  await withTransaction(tenantB, async (client) => {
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
  await seedOrdersTenant(ordersOrg);
  await seedSmallTenant(writeOrg, "2025-05-01", 1, "10.00", "42.50");
  await seedForeignTenant(foreignOrg);
});

afterAll(async () => {
  await withOwnerClient(async (client) => {
    await client.query("BEGIN");
    try {
      for (const orgId of trackedOrgIds) {
        await setTenant(client, orgId);
        await client.query("DELETE FROM order_items WHERE org_id = $1", [orgId]);
        await client.query("DELETE FROM orders WHERE org_id = $1", [orgId]);
        await client.query("DELETE FROM products WHERE org_id = $1", [orgId]);
        await client.query("DELETE FROM categories WHERE org_id = $1", [orgId]);
        await client.query("DELETE FROM customers WHERE org_id = $1", [orgId]);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    }
  });
});

describe("schema, migrations, and constraints", () => {
  it("applies all migrations and keeps the demo counts", async () => {
    const versions = await withOwnerTenant(
      demoOrg,
      async (client) => {
        const result = await client.query<{ version: string }>(
          "SELECT version FROM schema_migrations ORDER BY version",
        );
        return result.rows.map((row) => row.version);
      },
      { readOnly: true },
    );

    expect(versions).toEqual(
      expect.arrayContaining([
        "0001_create_flat_sales.sql",
        "0002_first_normal_form.sql",
        "0003_second_normal_form.sql",
        "0004_third_normal_form.sql",
        "0005_connector_role.sql",
        "0006_row_level_security.sql",
      ]),
    );

    const counts = await withOwnerTenant(
      demoOrg,
      async (client) => {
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
      },
      { readOnly: true },
    );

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
      withOwnerTenant(constraintOrg, (client) =>
        client.query(
          "INSERT INTO categories (org_id, category_id, name) VALUES ($1, 'CAT-BAD', '')",
          [constraintOrg],
        ),
      ),
    );
    await expectDatabaseError("23514", () =>
      withOwnerTenant(constraintOrg, (client) =>
        client.query(
          `INSERT INTO customers (org_id, customer_id, name, email, city)
           VALUES ($1, 'CUST-BAD', 'Bad Email', 'not-an-email', 'Lahore')`,
          [constraintOrg],
        ),
      ),
    );
    await expectDatabaseError("23514", () =>
      withOwnerTenant(constraintOrg, (client) =>
        client.query(
          `INSERT INTO products (org_id, product_id, name, category_id, list_price)
           VALUES ($1, 'PROD-BAD', 'Negative Price', 'CAT-TEST', -0.01)`,
          [constraintOrg],
        ),
      ),
    );
    await expectDatabaseError("23514", () =>
      withOwnerTenant(constraintOrg, (client) =>
        client.query(
          `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
           VALUES ($1, 'ORD-TEST', 'PROD-TEST', 0, 5.00)`,
          [constraintOrg],
        ),
      ),
    );
    await expectDatabaseError("23503", () =>
      withOwnerTenant(constraintOrg, (client) =>
        client.query(
          `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
           VALUES ($1, 'ORD-MISSING', 'PROD-TEST', 1, 5.00)`,
          [constraintOrg],
        ),
      ),
    );
    await expectDatabaseError("23505", () =>
      withOwnerTenant(constraintOrg, (client) =>
        client.query(
          `INSERT INTO customers (org_id, customer_id, name, email, city)
           VALUES ($1, 'CUST-DUP', 'Duplicate Email', 'test@example.com', 'Karachi')`,
          [constraintOrg],
        ),
      ),
    );
    await expectDatabaseError("23503", () =>
      withOwnerTenant(tenantA, (client) =>
        client.query(
          `INSERT INTO products (org_id, product_id, name, category_id, list_price)
           VALUES ($1, 'PROD-CROSS', 'Cross Tenant', 'CAT-ONLY-B', 10.00)`,
          [tenantA],
        ),
      ),
    );
    await expectDatabaseError("23503", () =>
      withOwnerTenant(tenantA, (client) =>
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

    await withTransaction(priceOrg, async (client) => {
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

    const sameOrderIds = await Promise.all(
      [tenantA, tenantB].map((orgId) =>
        withOwnerTenant(
          orgId,
          async (client) => {
            const result = await client.query<{ count: number }>(
              `SELECT COUNT(*)::int AS count
               FROM orders
               WHERE org_id = $1 AND order_id = 'ORD-TEST'`,
              [orgId],
            );
            return result.rows[0]?.count ?? 0;
          },
          { readOnly: true },
        ),
      ),
    );
    expect(sameOrderIds).toEqual([1, 1]);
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

describe("order listing and sales summaries", () => {
  it("lists orders newest first with a stable tie-breaker and scopes by company", async () => {
    const result = await listOrders(testEnv, identityFor(ordersOrg), {});
    const data = structuredContent<ListOrdersStructured>(result);
    expect(data.rowCount).toBe(6);
    expect(data.hasMore).toBe(false);
    expect(data.nextCursor).toBeNull();
    expect(data.rows.map((row) => row.order_id)).toEqual([
      "O-6",
      "O-5",
      "O-4",
      "O-3",
      "O-2",
      "O-1",
    ]);
    expect(data.rows[0]).toMatchObject({
      order_id: "O-6",
      order_date: "2025-04-01",
      customer_id: "C2",
      customer_name: "Bob",
      customer_city: "Karachi",
      item_count: 1,
      units: 1,
    });
    expect(Number(data.rows[0]?.revenue)).toBe(5);
    expect(data.rows[2]).toMatchObject({ order_id: "O-4", order_date: "2025-02-05" });
    expect(data.rows[3]).toMatchObject({ order_id: "O-3", order_date: "2025-02-05" });

    const resultA = await listOrders(testEnv, identityFor(tenantA), {});
    const dataA = structuredContent<ListOrdersStructured>(resultA);
    expect(dataA.rows.map((row) => row.order_id)).toEqual(["ORD-TEST"]);
    expect(Number(dataA.rows[0]?.revenue)).toBe(20);

    const resultB = await listOrders(testEnv, identityFor(tenantB), {});
    const dataB = structuredContent<ListOrdersStructured>(resultB);
    expect(dataB.rows.map((row) => row.order_id)).toEqual(["ORD-TEST"]);
    expect(Number(dataB.rows[0]?.revenue)).toBe(495);
  });

  it("pages with an opaque cursor and keeps the same order across pages", async () => {
    const first = structuredContent<ListOrdersStructured>(
      await listOrders(testEnv, identityFor(ordersOrg), { limit: 2 }),
    );
    expect(first.rows.map((row) => row.order_id)).toEqual(["O-6", "O-5"]);
    expect(first.hasMore).toBe(true);
    expect(typeof first.nextCursor).toBe("string");

    const second = structuredContent<ListOrdersStructured>(
      await listOrders(testEnv, identityFor(ordersOrg), {
        limit: 2,
        cursor: first.nextCursor ?? undefined,
      }),
    );
    expect(second.rows.map((row) => row.order_id)).toEqual(["O-4", "O-3"]);
    expect(second.hasMore).toBe(true);
    expect(typeof second.nextCursor).toBe("string");

    const third = structuredContent<ListOrdersStructured>(
      await listOrders(testEnv, identityFor(ordersOrg), {
        limit: 2,
        cursor: second.nextCursor ?? undefined,
      }),
    );
    expect(third.rows.map((row) => row.order_id)).toEqual(["O-2", "O-1"]);
    expect(third.hasMore).toBe(false);
    expect(third.nextCursor).toBeNull();

    const seen = [...first.rows, ...second.rows, ...third.rows].map(
      (row) => row.order_id,
    );
    expect(seen).toHaveLength(6);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("filters orders by date range, customer, and product", async () => {
    const byDate = structuredContent<ListOrdersStructured>(
      await listOrders(testEnv, identityFor(ordersOrg), {
        fromDate: "2025-02-01",
        toDate: "2025-02-28",
      }),
    );
    expect(byDate.rows.map((row) => row.order_id)).toEqual(["O-4", "O-3"]);

    const byCustomer = structuredContent<ListOrdersStructured>(
      await listOrders(testEnv, identityFor(ordersOrg), { customerId: "C1" }),
    );
    expect(byCustomer.rows.map((row) => row.order_id)).toEqual(["O-5", "O-3", "O-1"]);

    const byProduct = structuredContent<ListOrdersStructured>(
      await listOrders(testEnv, identityFor(ordersOrg), { productId: "P1" }),
    );
    expect(byProduct.rows.map((row) => row.order_id)).toEqual(["O-5", "O-2", "O-1"]);

    const combined = structuredContent<ListOrdersStructured>(
      await listOrders(testEnv, identityFor(ordersOrg), {
        customerId: "C1",
        productId: "P1",
      }),
    );
    expect(combined.rows.map((row) => row.order_id)).toEqual(["O-5", "O-1"]);

    const paged = structuredContent<ListOrdersStructured>(
      await listOrders(testEnv, identityFor(ordersOrg), {
        productId: "P1",
        limit: 2,
      }),
    );
    expect(paged.rows.map((row) => row.order_id)).toEqual(["O-5", "O-2"]);
    const nextPage = structuredContent<ListOrdersStructured>(
      await listOrders(testEnv, identityFor(ordersOrg), {
        productId: "P1",
        limit: 2,
        cursor: paged.nextCursor ?? undefined,
      }),
    );
    expect(nextPage.rows.map((row) => row.order_id)).toEqual(["O-1"]);
    expect(nextPage.hasMore).toBe(false);
  });

  it("validates list_orders and summary inputs and returns recoverable errors", async () => {
    const badCursor = await listOrders(testEnv, identityFor(ordersOrg), {
      cursor: "not-a-cursor",
    });
    expect(badCursor.isError).toBe(true);
    expect(badCursor.content[0]?.text).toContain("Invalid pagination cursor");

    const badRange = await listOrders(testEnv, identityFor(ordersOrg), {
      fromDate: "2025-02-01",
      toDate: "2025-01-01",
    });
    expect(badRange.isError).toBe(true);
    expect(badRange.content[0]?.text).toContain("fromDate must be on or before toDate");

    const badDate = await listOrders(testEnv, identityFor(ordersOrg), {
      fromDate: "2025-02-30",
    });
    expect(badDate.isError).toBe(true);

    expect(listOrdersInput.safeParse({ limit: 101 }).success).toBe(false);
    expect(listOrdersInput.safeParse({ fromDate: "02/01/2025" }).success).toBe(false);
    expect(listOrdersInput.safeParse({ limit: 5, customerId: "C1" }).success).toBe(true);
    expect(salesSummaryInput.safeParse({ groupBy: "year" }).success).toBe(false);
    expect(salesSummaryInput.safeParse({ groupBy: "month" }).success).toBe(true);
  });

  it("summarizes totals by month, product, and customer", async () => {
    const byMonth = structuredContent<SalesSummaryStructured>(
      await getSalesSummary(testEnv, identityFor(ordersOrg), { groupBy: "month" }),
    );
    expect(byMonth.groupBy).toBe("month");
    expect(byMonth.rowCount).toBe(4);
    expect(byMonth.rows.map((row) => row.month)).toEqual([
      "2025-01",
      "2025-02",
      "2025-03",
      "2025-04",
    ]);
    expect(byMonth.rows[0]).toMatchObject({ month: "2025-01", orders: 2 });
    expect(Number(byMonth.rows[0]?.revenue)).toBe(35);
    expect(Number(byMonth.rows[1]?.revenue)).toBe(31);
    expect(Number(byMonth.rows[2]?.revenue)).toBe(40);
    expect(Number(byMonth.rows[3]?.revenue)).toBe(5);

    const byProduct = structuredContent<SalesSummaryStructured>(
      await getSalesSummary(testEnv, identityFor(ordersOrg), { groupBy: "product" }),
    );
    expect(byProduct.groupBy).toBe("product");
    expect(byProduct.rowCount).toBe(3);
    expect(byProduct.rows.map((row) => row.product)).toEqual([
      "Widget",
      "Gizmo",
      "Gadget",
    ]);
    expect(byProduct.rows[0]).toMatchObject({
      product: "Widget",
      category: "Category A",
      units: 7,
    });
    expect(Number(byProduct.rows[0]?.revenue)).toBe(70);
    expect(Number(byProduct.rows[1]?.revenue)).toBe(21);
    expect(Number(byProduct.rows[2]?.revenue)).toBe(20);

    const byCustomer = structuredContent<SalesSummaryStructured>(
      await getSalesSummary(testEnv, identityFor(ordersOrg), { groupBy: "customer" }),
    );
    expect(byCustomer.groupBy).toBe("customer");
    expect(byCustomer.rowCount).toBe(3);
    expect(byCustomer.rows.map((row) => row.customer)).toEqual([
      "Alice",
      "Bob",
      "Carol",
    ]);
    expect(byCustomer.rows[0]).toMatchObject({
      customer: "Alice",
      city: "Lahore",
      orders: 3,
    });
    expect(Number(byCustomer.rows[0]?.revenue)).toBe(86);
    expect(Number(byCustomer.rows[1]?.revenue)).toBe(15);
    expect(Number(byCustomer.rows[2]?.revenue)).toBe(10);
  });

  it("scopes summaries to the caller's company and handles empty companies", async () => {
    const tenantASummary = structuredContent<SalesSummaryStructured>(
      await getSalesSummary(testEnv, identityFor(tenantA), { groupBy: "month" }),
    );
    expect(tenantASummary.rows).toHaveLength(1);
    expect(tenantASummary.rows[0]).toMatchObject({ month: "2025-01", orders: 1 });
    expect(Number(tenantASummary.rows[0]?.revenue)).toBe(20);

    const empty = structuredContent<SalesSummaryStructured>(
      await getSalesSummary(testEnv, identityFor(emptyOrg), { groupBy: "customer" }),
    );
    expect(empty.rowCount).toBe(0);
    expect(empty.rows).toEqual([]);
  });
});

describe("create_order", () => {
  it("creates an order and its items in one transaction with database prices", async () => {
    const result = await createOrder(testEnv, identityFor(writeOrg), {
      orderId: "ORD-NEW",
      customerId: "CUST-TEST",
      orderDate: "2025-06-01",
      items: [{ productId: "PROD-TEST", quantity: 2 }],
    });
    const data = structuredContent<CreateOrderStructured>(result);
    expect(data.order).toMatchObject({
      order_id: "ORD-NEW",
      order_date: "2025-06-01",
      customer_id: "CUST-TEST",
      customer_name: "Test Customer",
      item_count: 1,
      units: 2,
      total: "85.00",
    });
    expect(data.order.items).toEqual([
      {
        product_id: "PROD-TEST",
        product_name: "Test Product",
        quantity: 2,
        unit_price: "42.50",
        line_total: "85.00",
      },
    ]);
    expect(result.content[0]?.text).toContain("Created order ORD-NEW");

    const stored = await withOwnerTenant(writeOrg, async (client) => {
      const query = await client.query<{ unit_price: string; quantity: number }>(
        `SELECT unit_price::text AS unit_price, quantity
         FROM order_items
         WHERE org_id = $1 AND order_id = $2`,
        [writeOrg, "ORD-NEW"],
      );
      return query.rows;
    });
    expect(stored).toEqual([{ unit_price: "42.50", quantity: 2 }]);
  });

  it("rolls back the order header when an item cannot be inserted", async () => {
    const result = await createOrder(testEnv, identityFor(writeOrg), {
      orderId: "ORD-ROLLBACK",
      customerId: "CUST-TEST",
      orderDate: "2025-06-02",
      items: [
        { productId: "PROD-TEST", quantity: 1 },
        { productId: "PROD-MISSING", quantity: 1 },
      ],
    });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain("not found for this company");
    expect(await readOrderState(writeOrg, "ORD-ROLLBACK")).toEqual({
      orders: 0,
      items: 0,
    });
  });

  it("validates input and returns recoverable errors", async () => {
    const emptyItems = await createOrder(testEnv, identityFor(writeOrg), {
      orderId: "ORD-BAD-1",
      customerId: "CUST-TEST",
      orderDate: "2025-06-03",
      items: [],
    });
    expect(emptyItems.isError).toBe(true);
    expect(emptyItems.content[0]?.text).toContain("Invalid create_order input");

    const badQuantity = await createOrder(testEnv, identityFor(writeOrg), {
      orderId: "ORD-BAD-2",
      customerId: "CUST-TEST",
      orderDate: "2025-06-03",
      items: [{ productId: "PROD-TEST", quantity: 0 }],
    });
    expect(badQuantity.isError).toBe(true);
    expect(badQuantity.content[0]?.text).toContain("Invalid create_order input");

    const badDate = await createOrder(testEnv, identityFor(writeOrg), {
      orderId: "ORD-BAD-3",
      customerId: "CUST-TEST",
      orderDate: "2025-02-30",
      items: [{ productId: "PROD-TEST", quantity: 1 }],
    });
    expect(badDate.isError).toBe(true);
    expect(badDate.content[0]?.text).toContain("orderDate must be a real date");

    const duplicateProducts = await createOrder(testEnv, identityFor(writeOrg), {
      orderId: "ORD-BAD-4",
      customerId: "CUST-TEST",
      orderDate: "2025-06-03",
      items: [
        { productId: "PROD-TEST", quantity: 1 },
        { productId: "PROD-TEST", quantity: 2 },
      ],
    });
    expect(duplicateProducts.isError).toBe(true);
    expect(duplicateProducts.content[0]?.text).toContain(
      "Each product can appear only once",
    );

    const duplicateOrder = await createOrder(testEnv, identityFor(writeOrg), {
      orderId: "ORD-TEST",
      customerId: "CUST-TEST",
      orderDate: "2025-06-03",
      items: [{ productId: "PROD-TEST", quantity: 1 }],
    });
    expect(duplicateOrder.isError).toBe(true);
    expect(duplicateOrder.content[0]?.text).toContain("already exists");

    for (const orderId of ["ORD-BAD-1", "ORD-BAD-2", "ORD-BAD-3", "ORD-BAD-4"]) {
      expect(await readOrderState(writeOrg, orderId)).toEqual({ orders: 0, items: 0 });
    }

    expect(
      createOrderInput.safeParse({
        orderId: "ORD-OK",
        customerId: "CUST-TEST",
        orderDate: "2025-06-03",
        items: [{ productId: "PROD-TEST", quantity: 1 }],
      }).success,
    ).toBe(true);
    expect(createOrderInput.safeParse({ orderId: "", customerId: "CUST-TEST", orderDate: "2025-06-03", items: [{ productId: "PROD-TEST", quantity: 1 }] }).success).toBe(false);
    expect(createOrderInput.safeParse({ orderId: "ORD-X", customerId: "CUST-TEST", orderDate: "2025-06-03", items: [{ productId: "PROD-TEST", quantity: 1.5 }] }).success).toBe(false);
    expect(createOrderInput.safeParse({ orderId: "ORD-X", customerId: "CUST-TEST", orderDate: "06/03/2025", items: [{ productId: "PROD-TEST", quantity: 1 }] }).success).toBe(false);
  });

  it("rejects customers and products from another company and uses the caller's company", async () => {
    const foreignCustomer = await createOrder(testEnv, identityFor(writeOrg), {
      orderId: "ORD-FOREIGN-CUST",
      customerId: "CUST-FOREIGN",
      orderDate: "2025-06-04",
      items: [{ productId: "PROD-TEST", quantity: 1 }],
    });
    expect(foreignCustomer.isError).toBe(true);
    expect(foreignCustomer.content[0]?.text).toContain(
      'Customer "CUST-FOREIGN" was not found for this company',
    );
    expect(await readOrderState(writeOrg, "ORD-FOREIGN-CUST")).toEqual({
      orders: 0,
      items: 0,
    });

    const foreignProduct = await createOrder(testEnv, identityFor(writeOrg), {
      orderId: "ORD-FOREIGN-PROD",
      customerId: "CUST-TEST",
      orderDate: "2025-06-04",
      items: [
        { productId: "PROD-TEST", quantity: 1 },
        { productId: "PROD-FOREIGN", quantity: 1 },
      ],
    });
    expect(foreignProduct.isError).toBe(true);
    expect(foreignProduct.content[0]?.text).toContain(
      "Product not found for this company: PROD-FOREIGN",
    );
    expect(await readOrderState(writeOrg, "ORD-FOREIGN-PROD")).toEqual({
      orders: 0,
      items: 0,
    });

    const scopedInput: CreateOrderInput & { orgId: string } = {
      orderId: "ORD-SCOPED",
      customerId: "CUST-TEST",
      orderDate: "2025-06-05",
      items: [{ productId: "PROD-TEST", quantity: 1 }],
      orgId: foreignOrg,
    };
    const scopedResult = await createOrder(
      testEnv,
      identityFor(writeOrg),
      scopedInput,
    );
    const scopedData = structuredContent<CreateOrderStructured>(scopedResult);
    expect(scopedData.order.order_id).toBe("ORD-SCOPED");
    expect(scopedData.order.customer_id).toBe("CUST-TEST");
    expect(await readOrderState(writeOrg, "ORD-SCOPED")).toEqual({
      orders: 1,
      items: 1,
    });
    expect(await readOrderState(foreignOrg, "ORD-SCOPED")).toEqual({
      orders: 0,
      items: 0,
    });
  });
});
