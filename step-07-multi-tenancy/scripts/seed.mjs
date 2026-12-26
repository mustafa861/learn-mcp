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

async function setTenant(client, orgId) {
  await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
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
      // FORCE RLS applies to the seed role too, so read the demo company under
      // its own context before switching to the company receiving the copy.
      await setTenant(client, DEMO_ORG_ID);

      const demoCustomer = await client.query(
        "SELECT 1 FROM customers WHERE org_id = $1 LIMIT 1",
        [DEMO_ORG_ID],
      );
      if (demoCustomer.rowCount === 0) {
        throw new Error("No demo data found under org_demo. Apply migrations first.");
      }

      const categories = await client.query(
        `SELECT category_id, name
         FROM categories
         WHERE org_id = $1
         ORDER BY category_id`,
        [DEMO_ORG_ID],
      );
      const products = await client.query(
        `SELECT product_id, name, category_id, list_price::text AS list_price
         FROM products
         WHERE org_id = $1
         ORDER BY product_id`,
        [DEMO_ORG_ID],
      );
      const customers = await client.query(
        `SELECT customer_id, name, email, city
         FROM customers
         WHERE org_id = $1
         ORDER BY customer_id`,
        [DEMO_ORG_ID],
      );
      const orders = await client.query(
        `SELECT order_id, customer_id, order_date::text AS order_date
         FROM orders
         WHERE org_id = $1
         ORDER BY order_id`,
        [DEMO_ORG_ID],
      );
      const orderItems = await client.query(
        `SELECT order_id, product_id, quantity, unit_price::text AS unit_price
         FROM order_items
         WHERE org_id = $1
         ORDER BY order_id, product_id`,
        [DEMO_ORG_ID],
      );

      await setTenant(client, orgId);

      const insertedCategories = await client.query(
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
      counts.categories = insertedCategories.rowCount ?? 0;

      const insertedProducts = await client.query(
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
      counts.products = insertedProducts.rowCount ?? 0;

      const insertedCustomers = await client.query(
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
      counts.customers = insertedCustomers.rowCount ?? 0;

      const insertedOrders = await client.query(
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
      counts.orders = insertedOrders.rowCount ?? 0;

      const insertedOrderItems = await client.query(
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
      counts.orderItems = insertedOrderItems.rowCount ?? 0;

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
