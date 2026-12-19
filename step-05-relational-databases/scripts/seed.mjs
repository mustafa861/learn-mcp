import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;

const DEMO_ORG_ID = "org_demo";

function safeMessage(error, connectionString) {
  const message = error instanceof Error ? error.message : String(error);
  return connectionString ? message.split(connectionString).join("[redacted]") : message;
}

function parseOrgId(args) {
  const index = args.indexOf("--org");
  if (index === -1 || !args[index + 1]) {
    throw new Error("Usage: node scripts/seed.mjs --org <orgId>");
  }

  const orgId = args[index + 1].trim();
  if (!/^[A-Za-z0-9_-]+$/.test(orgId)) {
    throw new Error("The organization ID contains unsupported characters");
  }
  if (orgId === DEMO_ORG_ID) {
    throw new Error("Choose a company other than org_demo");
  }
  return orgId;
}

export async function seedDemoData({ connectionString, orgId } = {}) {
  if (!connectionString) {
    throw new Error("A database connection string is required");
  }
  if (!orgId || !/^[A-Za-z0-9_-]+$/.test(orgId)) {
    throw new Error("A valid organization ID is required");
  }
  if (orgId === DEMO_ORG_ID) {
    throw new Error("Choose a company other than org_demo");
  }

  const client = new Client({ connectionString });
  client.on("error", () => {
    // The awaiting query reports the failure; keep the process from crashing.
  });

  const counts = {
    categories: 0,
    products: 0,
    customers: 0,
    orders: 0,
    orderItems: 0,
  };

  try {
    await client.connect();
    await client.query("BEGIN");

    try {
      const demoCustomer = await client.query(
        "SELECT 1 FROM customers WHERE org_id = $1 LIMIT 1",
        [DEMO_ORG_ID],
      );
      if (demoCustomer.rowCount === 0) {
        throw new Error("No demo data found under org_demo. Apply migrations first.");
      }

      const categories = await client.query(
        `INSERT INTO categories (org_id, category_id, name)
         SELECT $1, category_id, name
         FROM categories
         WHERE org_id = $2
         ON CONFLICT DO NOTHING`,
        [orgId, DEMO_ORG_ID],
      );
      counts.categories = categories.rowCount ?? 0;

      const products = await client.query(
        `INSERT INTO products (org_id, product_id, name, category_id, list_price)
         SELECT $1, product_id, name, category_id, list_price
         FROM products
         WHERE org_id = $2
         ON CONFLICT DO NOTHING`,
        [orgId, DEMO_ORG_ID],
      );
      counts.products = products.rowCount ?? 0;

      const customers = await client.query(
        `INSERT INTO customers (org_id, customer_id, name, email, city)
         SELECT $1, customer_id, name, email, city
         FROM customers
         WHERE org_id = $2
         ON CONFLICT DO NOTHING`,
        [orgId, DEMO_ORG_ID],
      );
      counts.customers = customers.rowCount ?? 0;

      const orders = await client.query(
        `INSERT INTO orders (org_id, order_id, customer_id, order_date)
         SELECT $1, order_id, customer_id, order_date
         FROM orders
         WHERE org_id = $2
         ON CONFLICT DO NOTHING`,
        [orgId, DEMO_ORG_ID],
      );
      counts.orders = orders.rowCount ?? 0;

      const orderItems = await client.query(
        `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
         SELECT $1, order_id, product_id, quantity, unit_price
         FROM order_items
         WHERE org_id = $2
         ON CONFLICT DO NOTHING`,
        [orgId, DEMO_ORG_ID],
      );
      counts.orderItems = orderItems.rowCount ?? 0;

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    }

    return counts;
  } finally {
    await client.end().catch(() => {});
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const connectionString = process.env.DATABASE_URL_DIRECT || "";
  try {
    if (!connectionString) {
      throw new Error("DATABASE_URL_DIRECT is required");
    }
    const orgId = parseOrgId(process.argv.slice(2));
    const counts = await seedDemoData({ connectionString, orgId });
    console.log(
      `Seeded demo data: ${counts.customers} customers, ${counts.orders} orders, ` +
        `${counts.orderItems} order items.`,
    );
  } catch (error) {
    console.error(`Seed failed: ${safeMessage(error, connectionString)}`);
    process.exitCode = 1;
  }
}
