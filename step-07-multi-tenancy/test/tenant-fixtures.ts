import { setTenant, withOwnerClient, withOwnerTenant } from "./support.js";

export type IsolationTenant = {
  orgId: string;
  label: string;
  categoryId: string;
  categoryName: string;
  product1Id: string;
  product1Name: string;
  product2Id: string;
  product2Name: string;
  customerId: string;
  customerName: string;
  email: string;
  city: string;
  orderId: string;
  orderDate: string;
  quantity: number;
  unitPrice: string;
  revenue: number;
};

export async function seedIsolationTenant(options: {
  orgId: string;
  label: string;
  orderDate: string;
  quantity: number;
  unitPrice?: string;
}): Promise<IsolationTenant> {
  const { orgId, label, orderDate, quantity, unitPrice = "10.00" } = options;
  const tenant: IsolationTenant = {
    orgId,
    label,
    categoryId: `${label}-CAT`,
    categoryName: `${label} Category`,
    product1Id: `${label}-P1`,
    product1Name: `${label} Widget`,
    product2Id: `${label}-P2`,
    product2Name: `${label} Gadget`,
    customerId: `${label}-C1`,
    customerName: `${label} Customer`,
    email: `${label.toLowerCase()}@example.com`,
    city: `${label} City`,
    orderId: `${label}-ORD-1`,
    orderDate,
    quantity,
    unitPrice,
    revenue: quantity * Number(unitPrice),
  };

  await withOwnerTenant(orgId, async (client) => {
    await client.query(
      `INSERT INTO categories (org_id, category_id, name)
       VALUES ($1, $2, $3)`,
      [orgId, tenant.categoryId, tenant.categoryName],
    );
    await client.query(
      `INSERT INTO products (org_id, product_id, name, category_id, list_price)
       VALUES
         ($1, $2, $3, $4, $5),
         ($1, $6, $7, $4, $5)`,
      [
        orgId,
        tenant.product1Id,
        tenant.product1Name,
        tenant.categoryId,
        tenant.unitPrice,
        tenant.product2Id,
        tenant.product2Name,
      ],
    );
    await client.query(
      `INSERT INTO customers (org_id, customer_id, name, email, city)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        orgId,
        tenant.customerId,
        tenant.customerName,
        tenant.email,
        tenant.city,
      ],
    );
    await client.query(
      `INSERT INTO orders (org_id, order_id, customer_id, order_date)
       VALUES ($1, $2, $3, $4::date)`,
      [orgId, tenant.orderId, tenant.customerId, tenant.orderDate],
    );
    await client.query(
      `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        orgId,
        tenant.orderId,
        tenant.product1Id,
        quantity,
        unitPrice,
      ],
    );
  });

  return tenant;
}

export async function cleanupTenant(orgId: string): Promise<void> {
  await withOwnerClient(async (client) => {
    await client.query("BEGIN");
    try {
      await setTenant(client, orgId);
      await client.query("DELETE FROM order_items WHERE org_id = $1", [orgId]);
      await client.query("DELETE FROM orders WHERE org_id = $1", [orgId]);
      await client.query("DELETE FROM products WHERE org_id = $1", [orgId]);
      await client.query("DELETE FROM categories WHERE org_id = $1", [orgId]);
      await client.query("DELETE FROM customers WHERE org_id = $1", [orgId]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    }
  });
}
