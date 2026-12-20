export const businessQuestionNames = [
  "monthly_revenue",
  "revenue_by_category",
  "top_products",
  "best_customers",
  "orders_by_month",
  "average_order_value",
  "revenue_by_city",
  "top_categories_by_units",
  "customer_order_counts",
  "revenue_share_by_category",
] as const;

export type BusinessQuestionName = (typeof businessQuestionNames)[number];

export type BusinessQuestionDefinition = {
  description: string;
  flatNote: string;
  normalizedSql: string;
  flatSql: string;
};

const flatCte = `WITH flat AS (
  SELECT *
  FROM staging.flat_sales
  WHERE order_id IN (
    SELECT order_id
    FROM orders
    WHERE org_id = $1
  )
)`;

export const businessQuestions: Record<BusinessQuestionName, BusinessQuestionDefinition> = {
  monthly_revenue: {
    description: "Revenue and order count for each month.",
    flatNote: "The flat sheet counts a cell with several products once, so its revenue can be lower.",
    normalizedSql: `
      SELECT
        to_char(date_trunc('month', orders.order_date), 'YYYY-MM') AS month,
        SUM(order_items.quantity * order_items.unit_price)::numeric(12, 2) AS revenue,
        COUNT(DISTINCT orders.order_id)::int AS orders
      FROM orders
      JOIN order_items
        ON order_items.org_id = orders.org_id
       AND order_items.order_id = orders.order_id
      WHERE orders.org_id = $1
      GROUP BY 1
      ORDER BY 1;
    `,
    flatSql: `${flatCte}
      SELECT
        to_char(date_trunc('month', order_date), 'YYYY-MM') AS month,
        SUM(unit_price * quantity)::numeric(12, 2) AS revenue,
        COUNT(DISTINCT order_id)::int AS orders
      FROM flat
      GROUP BY 1
      ORDER BY 1;`,
  },
  revenue_by_category: {
    description: "Revenue by product category.",
    flatNote: "The flat sheet groups by the category cell, and a multi-product cell still counts once.",
    normalizedSql: `
      SELECT
        categories.name AS category,
        SUM(order_items.quantity * order_items.unit_price)::numeric(12, 2) AS revenue
      FROM order_items
      JOIN products
        ON products.org_id = order_items.org_id
       AND products.product_id = order_items.product_id
      JOIN categories
        ON categories.org_id = products.org_id
       AND categories.category_id = products.category_id
      WHERE order_items.org_id = $1
      GROUP BY categories.name
      ORDER BY revenue DESC, categories.name;
    `,
    flatSql: `${flatCte}
      SELECT
        category_name AS category,
        SUM(unit_price * quantity)::numeric(12, 2) AS revenue
      FROM flat
      GROUP BY category_name
      ORDER BY revenue DESC, category_name;`,
  },
  top_products: {
    description: "Top ten products by revenue.",
    flatNote: "The flat sheet groups by the product cell, so a cell with several products appears as one product.",
    normalizedSql: `
      SELECT
        products.name AS product,
        categories.name AS category,
        SUM(order_items.quantity)::int AS units,
        SUM(order_items.quantity * order_items.unit_price)::numeric(12, 2) AS revenue
      FROM order_items
      JOIN products
        ON products.org_id = order_items.org_id
       AND products.product_id = order_items.product_id
      JOIN categories
        ON categories.org_id = products.org_id
       AND categories.category_id = products.category_id
      WHERE order_items.org_id = $1
      GROUP BY products.name, categories.name
      ORDER BY revenue DESC, products.name
      LIMIT 10;
    `,
    flatSql: `${flatCte}
      SELECT
        product_names AS product,
        category_name AS category,
        SUM(quantity)::int AS units,
        SUM(unit_price * quantity)::numeric(12, 2) AS revenue
      FROM flat
      GROUP BY product_names, category_name
      ORDER BY revenue DESC, product_names
      LIMIT 10;`,
  },
  best_customers: {
    description: "Top ten customers by revenue, with city and order count.",
    flatNote: "The flat sheet groups by customer and city, so one customer with two cities appears twice.",
    normalizedSql: `
      SELECT
        customers.name AS customer,
        customers.city,
        COUNT(DISTINCT orders.order_id)::int AS orders,
        SUM(order_items.quantity * order_items.unit_price)::numeric(12, 2) AS revenue
      FROM customers
      JOIN orders
        ON orders.org_id = customers.org_id
       AND orders.customer_id = customers.customer_id
      JOIN order_items
        ON order_items.org_id = orders.org_id
       AND order_items.order_id = orders.order_id
      WHERE customers.org_id = $1
      GROUP BY customers.customer_id, customers.name, customers.city
      ORDER BY revenue DESC, customers.name
      LIMIT 10;
    `,
    flatSql: `${flatCte}
      SELECT
        customer_name AS customer,
        customer_city AS city,
        COUNT(DISTINCT order_id)::int AS orders,
        SUM(unit_price * quantity)::numeric(12, 2) AS revenue
      FROM flat
      GROUP BY customer_name, customer_email, customer_city
      ORDER BY revenue DESC, customer_name, customer_city
      LIMIT 10;`,
  },
  orders_by_month: {
    description: "Order count for each month.",
    flatNote: "Both sides count distinct order IDs, so duplicate lines in one order do not inflate the result.",
    normalizedSql: `
      SELECT
        to_char(date_trunc('month', order_date), 'YYYY-MM') AS month,
        COUNT(*)::int AS orders
      FROM orders
      WHERE org_id = $1
      GROUP BY 1
      ORDER BY 1;
    `,
    flatSql: `${flatCte}
      SELECT
        to_char(date_trunc('month', order_date), 'YYYY-MM') AS month,
        COUNT(DISTINCT order_id)::int AS orders
      FROM flat
      GROUP BY 1
      ORDER BY 1;`,
  },
  average_order_value: {
    description: "Average revenue per order and the number of orders.",
    flatNote: "The flat sheet counts a multi-product cell once when it builds each order total.",
    normalizedSql: `
      SELECT
        ROUND(AVG(order_total), 2)::numeric(12, 2) AS average_order_value,
        COUNT(*)::int AS orders
      FROM (
        SELECT
          orders.order_id,
          SUM(order_items.quantity * order_items.unit_price) AS order_total
        FROM orders
        JOIN order_items
          ON order_items.org_id = orders.org_id
         AND order_items.order_id = orders.order_id
        WHERE orders.org_id = $1
        GROUP BY orders.order_id
      ) AS totals;
    `,
    flatSql: `${flatCte},
      totals AS (
        SELECT
          order_id,
          SUM(unit_price * quantity) AS order_total
        FROM flat
        GROUP BY order_id
      )
      SELECT
        ROUND(AVG(order_total), 2)::numeric(12, 2) AS average_order_value,
        COUNT(*)::int AS orders
      FROM totals;`,
  },
  revenue_by_city: {
    description: "Revenue by customer city.",
    flatNote: "The flat sheet groups by the city on each row, so one customer with two cities is split.",
    normalizedSql: `
      SELECT
        customers.city,
        SUM(order_items.quantity * order_items.unit_price)::numeric(12, 2) AS revenue
      FROM customers
      JOIN orders
        ON orders.org_id = customers.org_id
       AND orders.customer_id = customers.customer_id
      JOIN order_items
        ON order_items.org_id = orders.org_id
       AND order_items.order_id = orders.order_id
      WHERE customers.org_id = $1
      GROUP BY customers.city
      ORDER BY revenue DESC, customers.city;
    `,
    flatSql: `${flatCte}
      SELECT
        customer_city AS city,
        SUM(unit_price * quantity)::numeric(12, 2) AS revenue
      FROM flat
      GROUP BY customer_city
      ORDER BY revenue DESC, customer_city;`,
  },
  top_categories_by_units: {
    description: "Top ten categories by units sold.",
    flatNote: "The flat sheet counts a multi-product cell once, so its unit totals can be lower.",
    normalizedSql: `
      SELECT
        categories.name AS category,
        SUM(order_items.quantity)::int AS units
      FROM order_items
      JOIN products
        ON products.org_id = order_items.org_id
       AND products.product_id = order_items.product_id
      JOIN categories
        ON categories.org_id = products.org_id
       AND categories.category_id = products.category_id
      WHERE order_items.org_id = $1
      GROUP BY categories.name
      ORDER BY units DESC, categories.name
      LIMIT 10;
    `,
    flatSql: `${flatCte}
      SELECT
        category_name AS category,
        SUM(quantity)::int AS units
      FROM flat
      GROUP BY category_name
      ORDER BY units DESC, category_name
      LIMIT 10;`,
  },
  customer_order_counts: {
    description: "Order count and latest order date for each customer.",
    flatNote: "The flat sheet groups by customer name and email; the normalized table groups by customer ID.",
    normalizedSql: `
      SELECT
        customers.name AS customer,
        COUNT(DISTINCT orders.order_id)::int AS order_count,
        to_char(MAX(orders.order_date), 'YYYY-MM-DD') AS latest_order
      FROM customers
      LEFT JOIN orders
        ON orders.org_id = customers.org_id
       AND orders.customer_id = customers.customer_id
      WHERE customers.org_id = $1
      GROUP BY customers.customer_id, customers.name
      ORDER BY order_count DESC, customers.name
      LIMIT 20;
    `,
    flatSql: `${flatCte}
      SELECT
        customer_name AS customer,
        COUNT(DISTINCT order_id)::int AS order_count,
        to_char(MAX(order_date), 'YYYY-MM-DD') AS latest_order
      FROM flat
      GROUP BY customer_name, customer_email
      ORDER BY order_count DESC, customer_name
      LIMIT 20;`,
  },
  revenue_share_by_category: {
    description: "Revenue and percentage share by category.",
    flatNote: "The flat shares use its undercounted revenue for cells with several products.",
    normalizedSql: `
      SELECT
        categories.name AS category,
        SUM(order_items.quantity * order_items.unit_price)::numeric(12, 2) AS revenue,
        ROUND(
          100 * SUM(order_items.quantity * order_items.unit_price)
            / SUM(SUM(order_items.quantity * order_items.unit_price)) OVER (),
          2
        )::numeric(5, 2) AS revenue_share_percent
      FROM order_items
      JOIN products
        ON products.org_id = order_items.org_id
       AND products.product_id = order_items.product_id
      JOIN categories
        ON categories.org_id = products.org_id
       AND categories.category_id = products.category_id
      WHERE order_items.org_id = $1
      GROUP BY categories.name
      ORDER BY revenue DESC, categories.name;
    `,
    flatSql: `${flatCte}
      SELECT
        category_name AS category,
        SUM(unit_price * quantity)::numeric(12, 2) AS revenue,
        ROUND(
          100 * SUM(unit_price * quantity)
            / SUM(SUM(unit_price * quantity)) OVER (),
          2
        )::numeric(5, 2) AS revenue_share_percent
      FROM flat
      GROUP BY category_name
      ORDER BY revenue DESC, category_name;`,
  },
};
