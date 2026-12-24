import type { QueryResultRow } from "pg";
import { z } from "zod";
import { forTenant } from "./db.js";
import type { Identity } from "./identity.js";
import {
  businessQuestions,
  type BusinessQuestionName,
} from "./sales-questions.js";

export type SalesToolResult = {
  content: Array<{ type: "text"; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

type SchemaColumnRow = QueryResultRow & {
  schema_name: string;
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: boolean;
};

type SchemaConstraintRow = QueryResultRow & {
  schema_name: string;
  table_name: string;
  constraint_name: string;
  constraint_type: string;
  definition: string;
};

type SchemaTable = {
  schema: string;
  name: string;
  columns: Array<{ name: string; type: string; nullable: boolean }>;
  constraints: Array<{ name: string; type: string; definition: string }>;
};

type CompareAuditRow = QueryResultRow & {
  flat_rows: number;
  normalized_items: number;
  flat_revenue: string;
  normalized_revenue: string;
  multi_product_rows: number;
  customers_with_multiple_cities: number;
};

type CityConflictRow = QueryResultRow & {
  customer_email: string;
  cities: string;
};

type OrderRow = QueryResultRow & {
  order_id: string;
  order_date: string;
  customer_id: string;
  customer_name: string;
  customer_city: string;
  item_count: number;
  units: number;
  revenue: string;
};

export const listOrdersInput = z.object({
  fromDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .describe("Inclusive start date in YYYY-MM-DD format.")
    .optional(),
  toDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .describe("Inclusive end date in YYYY-MM-DD format.")
    .optional(),
  customerId: z
    .string()
    .min(1)
    .max(128)
    .describe("Only include orders placed by this customer ID.")
    .optional(),
  productId: z
    .string()
    .min(1)
    .max(128)
    .describe("Only include orders that contain this product ID.")
    .optional(),
  cursor: z
    .string()
    .min(1)
    .max(1024)
    .describe("Opaque nextCursor from the previous page; omit for the first page.")
    .optional(),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .describe("Maximum orders to return, from 1 to 100. Defaults to 20.")
    .optional(),
});

export type ListOrdersInput = z.infer<typeof listOrdersInput>;

export const salesSummaryInput = z.object({
  groupBy: z
    .enum(["month", "product", "customer"])
    .describe("Group sales totals by month, product, or customer."),
});

export type SalesSummaryInput = z.infer<typeof salesSummaryInput>;
export type SalesSummaryGroup = SalesSummaryInput["groupBy"];

export const createOrderInput = z.object({
  orderId: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .describe("Unique order ID within the company, for example ORD-2025-101."),
  customerId: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .describe("ID of an existing customer in the signed-in user's company."),
  orderDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .describe("Order date in YYYY-MM-DD format."),
  items: z
    .array(
      z.object({
        productId: z
          .string()
          .trim()
          .min(1)
          .max(128)
          .describe("ID of an existing product in the signed-in user's company."),
        quantity: z
          .number()
          .int()
          .min(1)
          .max(1_000_000)
          .describe("Quantity to order, a positive whole number."),
      }),
    )
    .min(1)
    .max(100)
    .describe("One or more order lines. Each product may appear once."),
});

export type CreateOrderInput = z.infer<typeof createOrderInput>;

type CustomerNameRow = QueryResultRow & {
  customer_id: string;
  name: string;
};

type ProductPriceRow = QueryResultRow & {
  product_id: string;
  name: string;
  list_price: string;
};

type OrderItemRow = QueryResultRow & {
  product_id: string;
  quantity: number;
  unit_price: string;
};

const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/;

const summaryQuestionByGroup: Record<SalesSummaryGroup, BusinessQuestionName> = {
  month: "monthly_revenue",
  product: "top_products",
  customer: "best_customers",
};

const constraintLabels: Record<string, string> = {
  p: "primary_key",
  u: "unique",
  f: "foreign_key",
  c: "check",
  x: "exclusion",
};

const compareAuditSql = `
  WITH flat AS (
    SELECT *
    FROM staging.flat_sales
    WHERE order_id IN (
      SELECT order_id
      FROM orders
      WHERE org_id = $1
    )
  )
  SELECT
    (SELECT COUNT(*)::int FROM flat) AS flat_rows,
    (SELECT COUNT(*)::int FROM order_items WHERE org_id = $1) AS normalized_items,
    (SELECT COALESCE(SUM(unit_price * quantity), 0)::numeric(12, 2) FROM flat) AS flat_revenue,
    (SELECT COALESCE(SUM(quantity * unit_price), 0)::numeric(12, 2) FROM order_items WHERE org_id = $1) AS normalized_revenue,
    (SELECT COUNT(*)::int FROM flat WHERE position(';' in product_names) > 0) AS multi_product_rows,
    (SELECT COUNT(*)::int FROM (
       SELECT customer_email
       FROM flat
       GROUP BY customer_email
       HAVING COUNT(DISTINCT customer_city) > 1
     ) AS conflicts) AS customers_with_multiple_cities;
`;

const cityConflictSql = `
  WITH flat AS (
    SELECT *
    FROM staging.flat_sales
    WHERE order_id IN (
      SELECT order_id
      FROM orders
      WHERE org_id = $1
    )
  )
  SELECT
    customer_email,
    string_agg(DISTINCT customer_city, ', ' ORDER BY customer_city) AS cities
  FROM flat
  GROUP BY customer_email
  HAVING COUNT(DISTINCT customer_city) > 1
  ORDER BY customer_email;
`;

export const designComparisonSql = {
  audit: compareAuditSql,
  cityConflicts: cityConflictSql,
} as const;

export const createOrderSql = {
  findCustomer: `SELECT customer_id, name
    FROM customers
    WHERE org_id = $1 AND customer_id = $2`,
  findExistingOrder: `SELECT 1
    FROM orders
    WHERE org_id = $1 AND order_id = $2`,
  insertOrder: `INSERT INTO orders (org_id, order_id, customer_id, order_date)
    VALUES ($1, $2, $3, $4::date)`,
  findProducts: `SELECT product_id, name, list_price
    FROM products
    WHERE org_id = $1 AND product_id = ANY($2::text[])`,
  insertOrderItem: `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
    SELECT $1, $2, $3, $4, products.list_price
    FROM products
    WHERE products.org_id = $1 AND products.product_id = $3
    RETURNING product_id, quantity, unit_price`,
} as const;

function textResult(text: string, isError = false): SalesToolResult {
  return {
    content: [{ type: "text", text }],
    ...(isError ? { isError: true } : {}),
  };
}

const safeDatabaseErrorMessages = new Set([
  "Database connection is not configured.",
  "Tenant context is required.",
]);

function safeMessage(error: unknown): string {
  if (error instanceof Error && safeDatabaseErrorMessages.has(error.message)) {
    return error.message;
  }
  return "The database request could not be completed.";
}

class CreateOrderError extends Error {}

function isValidDateOnly(value: string): boolean {
  if (!isoDatePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

function encodeOrderCursor(orderDate: string, orderId: string): string {
  return encodeURIComponent(JSON.stringify({ d: orderDate, i: orderId }));
}

function decodeOrderCursor(value: string): { orderDate: string; orderId: string } | null {
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(value));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    if (
      typeof record.d !== "string" ||
      typeof record.i !== "string" ||
      !isValidDateOnly(record.d) ||
      record.i.length === 0 ||
      record.i.length > 128
    ) {
      return null;
    }
    return { orderDate: record.d, orderId: record.i };
  } catch {
    return null;
  }
}

export function buildListOrdersQuery(
  orgId: string,
  options: ListOrdersInput,
  cursor: { orderDate: string; orderId: string } | null = null,
): { sql: string; params: Array<string | number> } {
  const limit = options.limit ?? 20;
  const params: Array<string | number> = [orgId];
  const conditions = ["o.org_id = $1"];

  if (options.fromDate) {
    params.push(options.fromDate);
    conditions.push(`o.order_date >= $${params.length}::date`);
  }
  if (options.toDate) {
    params.push(options.toDate);
    conditions.push(`o.order_date <= $${params.length}::date`);
  }
  if (options.customerId) {
    params.push(options.customerId);
    conditions.push(`o.customer_id = $${params.length}`);
  }
  if (options.productId) {
    params.push(options.productId);
    conditions.push(`EXISTS (
      SELECT 1
      FROM order_items AS filtered_items
      WHERE filtered_items.org_id = o.org_id
        AND filtered_items.order_id = o.order_id
        AND filtered_items.product_id = $${params.length}
    )`);
  }
  if (cursor) {
    params.push(cursor.orderDate);
    const dateParam = params.length;
    params.push(cursor.orderId);
    const idParam = params.length;
    conditions.push(
      `(o.order_date, o.order_id) < ($${dateParam}::date, $${idParam}::text)`,
    );
  }

  params.push(limit + 1);
  const limitParam = params.length;

  const sql = `
    SELECT
      o.order_id,
      to_char(o.order_date, 'YYYY-MM-DD') AS order_date,
      o.customer_id,
      customers.name AS customer_name,
      customers.city AS customer_city,
      COUNT(order_items.product_id)::int AS item_count,
      COALESCE(SUM(order_items.quantity), 0)::int AS units,
      COALESCE(SUM(order_items.quantity * order_items.unit_price), 0)::numeric(12, 2) AS revenue
    FROM orders AS o
    JOIN customers
      ON customers.org_id = o.org_id
     AND customers.customer_id = o.customer_id
    LEFT JOIN order_items
      ON order_items.org_id = o.org_id
     AND order_items.order_id = o.order_id
    WHERE ${conditions.join("\n      AND ")}
    GROUP BY
      o.org_id,
      o.order_id,
      o.order_date,
      o.customer_id,
      customers.name,
      customers.city
    ORDER BY o.order_date DESC, o.order_id DESC
    LIMIT $${limitParam};
  `;

  return { sql, params };
}

export async function describeSchema(
  env: Env,
  _identity: Identity,
): Promise<SalesToolResult> {
  try {
    const tables = await forTenant(
      env,
      _identity,
      async (client) => {
        const columns = await client.query<SchemaColumnRow>(`
          SELECT
            namespaces.nspname AS schema_name,
            relations.relname AS table_name,
            attributes.attname AS column_name,
            format_type(attributes.atttypid, attributes.atttypmod) AS data_type,
            NOT attributes.attnotnull AS is_nullable
          FROM pg_catalog.pg_class AS relations
          JOIN pg_catalog.pg_namespace AS namespaces
            ON namespaces.oid = relations.relnamespace
          JOIN pg_catalog.pg_attribute AS attributes
            ON attributes.attrelid = relations.oid
           AND attributes.attnum > 0
           AND NOT attributes.attisdropped
          WHERE relations.relkind = 'r'
            AND namespaces.nspname IN ('public', 'staging')
            AND relations.relname <> 'schema_migrations'
          ORDER BY namespaces.nspname, relations.relname, attributes.attnum;
        `);

        const constraints = await client.query<SchemaConstraintRow>(`
          SELECT
            namespaces.nspname AS schema_name,
            relations.relname AS table_name,
            cons.conname AS constraint_name,
            cons.contype::text AS constraint_type,
            pg_get_constraintdef(cons.oid) AS definition
          FROM pg_catalog.pg_constraint AS cons
          JOIN pg_catalog.pg_class AS relations
            ON relations.oid = cons.conrelid
          JOIN pg_catalog.pg_namespace AS namespaces
            ON namespaces.oid = relations.relnamespace
          WHERE namespaces.nspname IN ('public', 'staging')
            AND relations.relname <> 'schema_migrations'
          ORDER BY
            namespaces.nspname,
            relations.relname,
            CASE cons.contype
              WHEN 'p' THEN 1
              WHEN 'u' THEN 2
              WHEN 'f' THEN 3
              WHEN 'c' THEN 4
              ELSE 5
            END,
            cons.conname;
        `);

        const byName = new Map<string, SchemaTable>();

        const tableFor = (schema: string, name: string): SchemaTable => {
          const key = `${schema}.${name}`;
          const existing = byName.get(key);
          if (existing) return existing;
          const table: SchemaTable = {
            schema,
            name,
            columns: [],
            constraints: [],
          };
          byName.set(key, table);
          return table;
        };

        for (const row of columns.rows) {
          tableFor(row.schema_name, row.table_name).columns.push({
            name: row.column_name,
            type: row.data_type,
            nullable: row.is_nullable,
          });
        }

        for (const row of constraints.rows) {
          tableFor(row.schema_name, row.table_name).constraints.push({
            name: row.constraint_name,
            type: constraintLabels[row.constraint_type] ?? row.constraint_type,
            definition: row.definition,
          });
        }

        return Array.from(byName.values());
      },
      { readOnly: true },
    );

    if (tables.length === 0) {
      return textResult("No application tables were found. Apply the migrations first.", true);
    }

    const constraintOrder = (type: string): number => {
      if (type === "primary_key") return 0;
      if (type === "foreign_key") return 1;
      return 2;
    };

    const tableBlocks = tables.map((table) => {
      const columns = table.columns
        .map(
          (column) =>
            `${column.name} ${column.type}${column.nullable ? "" : " NOT NULL"}`,
        )
        .join(", ");
      const constraints = [...table.constraints]
        .sort((a, b) => constraintOrder(a.type) - constraintOrder(b.type))
        .map(
          (constraint) =>
            `Constraints: ${constraint.type}: ${constraint.definition}`,
        );
      return [
        `${table.schema}.${table.name}`,
        `Columns: ${columns}`,
        ...constraints,
      ].join("\n");
    });

    return {
      content: [
        {
          type: "text",
          text: [`Found ${tables.length} tables.`, ...tableBlocks].join("\n"),
        },
      ],
      structuredContent: {
        tableCount: tables.length,
        tables,
      },
    };
  } catch (error) {
    return textResult(`Could not describe the schema: ${safeMessage(error)}`, true);
  }
}

export async function answerBusinessQuestion(
  env: Env,
  identity: Identity,
  question: BusinessQuestionName,
): Promise<SalesToolResult> {
  const definition = businessQuestions[question];
  if (!definition) {
    return textResult(`Unknown business question "${question}".`, true);
  }

  try {
    const rows = await forTenant(
      env,
      identity,
      async (client) => {
        const result = await client.query<QueryResultRow>(
          definition.normalizedSql,
          [identity.orgId],
        );
        return result.rows;
      },
      { readOnly: true },
    );

    const preview = rows
      .map((row) => JSON.stringify(row))
      .join("\n");
    const text = rows.length === 0
      ? `${definition.description} No rows returned for this company.`
      : `${definition.description} Returned ${rows.length} row${rows.length === 1 ? "" : "s"}.${preview ? `\n${preview}` : ""}`;

    return {
      content: [{ type: "text", text }],
      structuredContent: {
        question,
        description: definition.description,
        rowCount: rows.length,
        rows,
      },
    };
  } catch (error) {
    return textResult(
      `Could not answer the business question: ${safeMessage(error)}`,
      true,
    );
  }
}

export async function listOrders(
  env: Env,
  identity: Identity,
  input: ListOrdersInput,
): Promise<SalesToolResult> {
  const parsed = listOrdersInput.safeParse(input);
  if (!parsed.success) {
    return textResult("Invalid list_orders input. Check the filters and try again.", true);
  }
  const options = parsed.data;

  if (options.fromDate && !isValidDateOnly(options.fromDate)) {
    return textResult("fromDate must be a real date in YYYY-MM-DD format.", true);
  }
  if (options.toDate && !isValidDateOnly(options.toDate)) {
    return textResult("toDate must be a real date in YYYY-MM-DD format.", true);
  }
  if (options.fromDate && options.toDate && options.fromDate > options.toDate) {
    return textResult("fromDate must be on or before toDate.", true);
  }

  const cursor = options.cursor ? decodeOrderCursor(options.cursor) : null;
  if (options.cursor && !cursor) {
    return textResult(
      "Invalid pagination cursor. Retry without a cursor to start from the first page.",
      true,
    );
  }

  const limit = options.limit ?? 20;
  const { sql, params } = buildListOrdersQuery(identity.orgId, options, cursor);

  try {
    const rows = await forTenant(
      env,
      identity,
      async (client) => {
        const result = await client.query<OrderRow>(sql, params);
        return result.rows;
      },
      { readOnly: true },
    );

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const lastRow = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && lastRow
        ? encodeOrderCursor(lastRow.order_date, lastRow.order_id)
        : null;

    const preview = pageRows.map((row) => JSON.stringify(row)).join("\n");
    const summaryParts = [
      `Returned ${pageRows.length} order${pageRows.length === 1 ? "" : "s"}.`,
    ];
    if (hasMore) summaryParts.push("More orders are available.");
    if (nextCursor) summaryParts.push(`Next cursor: ${nextCursor}`);
    const text =
      pageRows.length === 0
        ? "No orders matched these filters."
        : `${summaryParts.join(" ")}${preview ? `\n${preview}` : ""}`;

    return {
      content: [{ type: "text", text }],
      structuredContent: {
        filters: {
          fromDate: options.fromDate ?? null,
          toDate: options.toDate ?? null,
          customerId: options.customerId ?? null,
          productId: options.productId ?? null,
        },
        limit,
        rowCount: pageRows.length,
        hasMore,
        nextCursor,
        rows: pageRows,
      },
    };
  } catch (error) {
    return textResult(`Could not list orders: ${safeMessage(error)}`, true);
  }
}

export async function getSalesSummary(
  env: Env,
  identity: Identity,
  input: SalesSummaryInput,
): Promise<SalesToolResult> {
  const parsed = salesSummaryInput.safeParse(input);
  if (!parsed.success) {
    return textResult(
      "Invalid get_sales_summary input. groupBy must be month, product, or customer.",
      true,
    );
  }
  const groupBy = parsed.data.groupBy;
  const question = summaryQuestionByGroup[groupBy];
  const definition = businessQuestions[question];
  if (!definition) {
    return textResult(`No summary query is defined for groupBy "${groupBy}".`, true);
  }

  try {
    const rows = await forTenant(
      env,
      identity,
      async (client) => {
        const result = await client.query<QueryResultRow>(
          definition.normalizedSql,
          [identity.orgId],
        );
        return result.rows;
      },
      { readOnly: true },
    );

    const preview = rows.map((row) => JSON.stringify(row)).join("\n");
    const text =
      rows.length === 0
        ? `${definition.description} No rows returned for this company.`
        : `${definition.description} Returned ${rows.length} row${rows.length === 1 ? "" : "s"}.${preview ? `\n${preview}` : ""}`;

    return {
      content: [{ type: "text", text }],
      structuredContent: {
        groupBy,
        question,
        description: definition.description,
        rowCount: rows.length,
        rows,
      },
    };
  } catch (error) {
    return textResult(`Could not summarize sales: ${safeMessage(error)}`, true);
  }
}

export async function createOrder(
  env: Env,
  identity: Identity,
  input: CreateOrderInput,
): Promise<SalesToolResult> {
  const parsed = createOrderInput.safeParse(input);
  if (!parsed.success) {
    return textResult(
      "Invalid create_order input. Provide an orderId, customerId, valid orderDate, and at least one item with a positive whole-number quantity.",
      true,
    );
  }
  const options = parsed.data;

  if (!isValidDateOnly(options.orderDate)) {
    return textResult("orderDate must be a real date in YYYY-MM-DD format.", true);
  }

  const productIds = options.items.map((item) => item.productId);
  if (new Set(productIds).size !== productIds.length) {
    return textResult(
      "Each product can appear only once in an order. Combine duplicate product lines into one quantity.",
      true,
    );
  }

  try {
    const created = await forTenant(env, identity, async (client) => {
      const customer = await client.query<CustomerNameRow>(
        createOrderSql.findCustomer,
        [identity.orgId, options.customerId],
      );
      const customerRow = customer.rows[0];
      if (!customerRow) {
        throw new CreateOrderError(
          `Customer "${options.customerId}" was not found for this company.`,
        );
      }

      const existing = await client.query(createOrderSql.findExistingOrder, [
        identity.orgId,
        options.orderId,
      ]);
      if (existing.rows.length > 0) {
        throw new CreateOrderError(
          `Order "${options.orderId}" already exists for this company.`,
        );
      }

      await client.query(createOrderSql.insertOrder, [
        identity.orgId,
        options.orderId,
        options.customerId,
        options.orderDate,
      ]);

      const products = await client.query<ProductPriceRow>(
        createOrderSql.findProducts,
        [identity.orgId, productIds],
      );
      const priceById = new Map(
        products.rows.map((row) => [row.product_id, row]),
      );
      const missing = productIds.filter((productId) => !priceById.has(productId));
      if (missing.length > 0) {
        throw new CreateOrderError(
          `Product${missing.length === 1 ? "" : "s"} not found for this company: ${missing.join(", ")}.`,
        );
      }

      const items: Array<{
        product_id: string;
        product_name: string;
        quantity: number;
        unit_price: string;
        line_total: string;
      }> = [];
      for (const item of options.items) {
        const product = priceById.get(item.productId);
        if (!product) {
          throw new CreateOrderError(
            `Product "${item.productId}" was not found for this company.`,
          );
        }
        const inserted = await client.query<OrderItemRow>(
          createOrderSql.insertOrderItem,
          [identity.orgId, options.orderId, item.productId, item.quantity],
        );
        const row = inserted.rows[0];
        if (!row) {
          throw new CreateOrderError(
            `Product "${item.productId}" was not found for this company.`,
          );
        }
        const lineTotal = (
          Number(row.unit_price) * row.quantity
        ).toFixed(2);
        items.push({
          product_id: row.product_id,
          product_name: product.name,
          quantity: row.quantity,
          unit_price: row.unit_price,
          line_total: lineTotal,
        });
      }

      const total = items
        .reduce((sum, item) => sum + Number(item.line_total), 0)
        .toFixed(2);
      const units = items.reduce((sum, item) => sum + item.quantity, 0);

      return {
        order_id: options.orderId,
        order_date: options.orderDate,
        customer_id: customerRow.customer_id,
        customer_name: customerRow.name,
        items,
        item_count: items.length,
        units,
        total,
      };
    });

    const itemPreview = created.items
      .map(
        (item) =>
          `${item.quantity} x ${item.product_name} (${item.product_id}) @ ${item.unit_price} = ${item.line_total}`,
      )
      .join("; ");
    const text = [
      `Created order ${created.order_id} for ${created.customer_name} on ${created.order_date} with ${created.item_count} item${created.item_count === 1 ? "" : "s"} and ${created.units} unit${created.units === 1 ? "" : "s"}, total ${created.total}.`,
      ...(itemPreview ? [itemPreview] : []),
    ].join("\n");

    return {
      content: [{ type: "text", text }],
      structuredContent: { order: created },
    };
  } catch (error) {
    if (error instanceof CreateOrderError) {
      return textResult(`Could not create order: ${error.message}`, true);
    }
    const code =
      error && typeof error === "object" && "code" in error
        ? (error as { code?: unknown }).code
        : undefined;
    if (code === "23505") {
      return textResult(
        `Could not create order: order "${options.orderId}" already exists for this company.`,
        true,
      );
    }
    return textResult(`Could not create order: ${safeMessage(error)}`, true);
  }
}

export async function compareDesigns(
  env: Env,
  identity: Identity,
  question: BusinessQuestionName,
): Promise<SalesToolResult> {
  const definition = businessQuestions[question];
  if (!definition) {
    return textResult(`Unknown business question "${question}".`, true);
  }

  try {
    const compared = await forTenant(
      env,
      identity,
      async (client) => {
        const flat = await client.query<QueryResultRow>(
          definition.flatSql,
          [identity.orgId],
        );
        const normalized = await client.query<QueryResultRow>(
          definition.normalizedSql,
          [identity.orgId],
        );
        const audit = await client.query<CompareAuditRow>(
          designComparisonSql.audit,
          [identity.orgId],
        );
        const conflicts = await client.query<CityConflictRow>(
          designComparisonSql.cityConflicts,
          [identity.orgId],
        );

        return {
          flatRows: flat.rows,
          normalizedRows: normalized.rows,
          audit: audit.rows[0],
          cityConflicts: conflicts.rows,
        };
      },
      { readOnly: true },
    );

    if (!compared.audit) {
      return textResult("The comparison audit returned no rows.", true);
    }

    const revenueDifference =
      Number(compared.audit.normalized_revenue) -
      Number(compared.audit.flat_revenue);
    const flatDemoRowsMissing = compared.flatRows.length === 0;
    const anomalies: string[] = [];

    if (flatDemoRowsMissing) {
      anomalies.push(
        "This company has no flat demo rows. Run the seed script for this company (for example `npm run db:seed -- --org <orgId>`) to add matching demo rows.",
      );
    }

    if (compared.audit.multi_product_rows > 0) {
      anomalies.push(
        `The flat sheet puts several products in one cell in ${compared.audit.multi_product_rows} order${compared.audit.multi_product_rows === 1 ? "" : "s"}; its totals count that cell once.`,
      );
    }

    if (compared.audit.flat_rows !== compared.audit.normalized_items) {
      anomalies.push(
        `The flat sheet has ${compared.audit.flat_rows} rows; the normalized tables have ${compared.audit.normalized_items} order items.`,
      );
    }

    if (compared.audit.customers_with_multiple_cities > 0) {
      const details = compared.cityConflicts
        .map((row) => `${row.customer_email} (${row.cities})`)
        .join("; ");
      anomalies.push(
        `The flat sheet gives ${compared.audit.customers_with_multiple_cities} customer${compared.audit.customers_with_multiple_cities === 1 ? "" : "s"} more than one city${details ? `: ${details}` : ""}. The normalized customers table keeps one city from the latest order.`,
      );
    }

    if (revenueDifference !== 0) {
      anomalies.push(
        `Flat revenue is ${compared.audit.flat_revenue}; normalized revenue is ${compared.audit.normalized_revenue}; the difference is ${revenueDifference.toFixed(2)}.`,
      );
    }

    if (compared.flatRows.length !== compared.normalizedRows.length) {
      anomalies.push(
        `The flat query returned ${compared.flatRows.length} rows; the normalized query returned ${compared.normalizedRows.length}.`,
      );
    }

    if (anomalies.length === 0) {
      anomalies.push(
        "No row-count or revenue difference was detected for this question; compare the row groupings for the design effect.",
      );
    }

    const text = [
      `${definition.description}`,
      `Flat result: ${compared.flatRows.length} row${compared.flatRows.length === 1 ? "" : "s"}. Normalized result: ${compared.normalizedRows.length} row${compared.normalizedRows.length === 1 ? "" : "s"}.`,
      ...anomalies.map((anomaly) => `- ${anomaly}`),
      `Flat comparison note: ${definition.flatNote}`,
      "The flat sheet has no company column; comparison rows are matched by the order IDs in this company.",
    ].join("\n");

    return {
      content: [{ type: "text", text }],
      structuredContent: {
        question,
        description: definition.description,
        flatNote: definition.flatNote,
        flatDemoRowsMissing,
        flatRows: compared.flatRows,
        normalizedRows: compared.normalizedRows,
        summary: {
          flatRows: compared.audit.flat_rows,
          normalizedItems: compared.audit.normalized_items,
          flatRevenue: compared.audit.flat_revenue,
          normalizedRevenue: compared.audit.normalized_revenue,
          revenueDifference: revenueDifference.toFixed(2),
          multiProductRows: compared.audit.multi_product_rows,
          customersWithMultipleCities:
            compared.audit.customers_with_multiple_cities,
        },
        cityConflicts: compared.cityConflicts,
        anomalies,
      },
    };
  } catch (error) {
    return textResult(
      `Could not compare the designs: ${safeMessage(error)}`,
      true,
    );
  }
}
