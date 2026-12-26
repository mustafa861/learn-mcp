-- Third normal form: separate customers and categories, and keep only references in the facts.
CREATE TABLE categories (
  org_id text NOT NULL,
  category_id text NOT NULL,
  name text NOT NULL,
  PRIMARY KEY (org_id, category_id),
  UNIQUE (org_id, name),
  CHECK (org_id <> ''),
  CHECK (category_id <> ''),
  CHECK (name <> '')
);

CREATE TABLE customers (
  org_id text NOT NULL,
  customer_id text NOT NULL,
  name text NOT NULL,
  email text NOT NULL,
  city text NOT NULL,
  PRIMARY KEY (org_id, customer_id),
  UNIQUE (org_id, email),
  CHECK (org_id <> ''),
  CHECK (customer_id <> ''),
  CHECK (name <> ''),
  CHECK (position('@' in email) > 1),
  CHECK (city <> '')
);

CREATE TABLE products (
  org_id text NOT NULL,
  product_id text NOT NULL,
  name text NOT NULL,
  category_id text NOT NULL,
  list_price numeric(10, 2) NOT NULL,
  PRIMARY KEY (org_id, product_id),
  UNIQUE (org_id, name),
  CHECK (org_id <> ''),
  CHECK (product_id <> ''),
  CHECK (name <> ''),
  CHECK (list_price >= 0),
  FOREIGN KEY (org_id, category_id) REFERENCES categories (org_id, category_id)
);

CREATE TABLE orders (
  org_id text NOT NULL,
  order_id text NOT NULL,
  customer_id text NOT NULL,
  order_date date NOT NULL,
  PRIMARY KEY (org_id, order_id),
  CHECK (org_id <> ''),
  CHECK (order_id <> ''),
  FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, customer_id)
);

CREATE TABLE order_items (
  org_id text NOT NULL,
  order_id text NOT NULL,
  product_id text NOT NULL,
  quantity integer NOT NULL,
  unit_price numeric(10, 2) NOT NULL,
  PRIMARY KEY (org_id, order_id, product_id),
  CHECK (org_id <> ''),
  CHECK (quantity > 0),
  CHECK (unit_price >= 0),
  FOREIGN KEY (org_id, order_id) REFERENCES orders (org_id, order_id),
  FOREIGN KEY (org_id, product_id) REFERENCES products (org_id, product_id)
);

CREATE INDEX products_category_idx ON products (org_id, category_id);
CREATE INDEX orders_customer_idx ON orders (org_id, customer_id);
CREATE INDEX orders_date_idx ON orders (org_id, order_date);
CREATE INDEX order_items_product_idx ON order_items (org_id, product_id);

WITH ranked AS (
  SELECT
    category_name,
    row_number() OVER (ORDER BY category_name) AS category_number
  FROM (
    SELECT DISTINCT category_name
    FROM staging.products_2nf
  ) AS distinct_categories
)
INSERT INTO categories (org_id, category_id, name)
SELECT
  'org_demo',
  'CAT-' || lpad(category_number::text, 2, '0'),
  category_name
FROM ranked;

-- The demo has one customer with two cities; keep the city from the latest order.
WITH latest AS (
  SELECT DISTINCT ON (customer_email)
    customer_name,
    customer_email,
    customer_city
  FROM staging.orders_2nf
  ORDER BY customer_email, order_date DESC, order_id DESC
),
ranked AS (
  SELECT
    customer_name,
    customer_email,
    customer_city,
    row_number() OVER (ORDER BY customer_email) AS customer_number
  FROM latest
)
INSERT INTO customers (org_id, customer_id, name, email, city)
SELECT
  'org_demo',
  'CUST-' || lpad(customer_number::text, 3, '0'),
  customer_name,
  customer_email,
  customer_city
FROM ranked;

WITH ranked AS (
  SELECT
    product_name,
    category_name,
    list_price,
    row_number() OVER (ORDER BY product_name) AS product_number
  FROM staging.products_2nf
)
INSERT INTO products (org_id, product_id, name, category_id, list_price)
SELECT
  'org_demo',
  'PROD-' || lpad(product_number::text, 3, '0'),
  ranked.product_name,
  categories.category_id,
  ranked.list_price
FROM ranked
JOIN categories
  ON categories.org_id = 'org_demo'
 AND categories.name = ranked.category_name;

INSERT INTO orders (org_id, order_id, customer_id, order_date)
SELECT
  'org_demo',
  orders_2nf.order_id,
  customers.customer_id,
  orders_2nf.order_date
FROM staging.orders_2nf
JOIN customers
  ON customers.org_id = 'org_demo'
 AND customers.email = orders_2nf.customer_email;

-- unit_price stays on order_items on purpose: it records the price on the sale,
-- while products.list_price is the current catalog price.
INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
SELECT
  'org_demo',
  order_items_2nf.order_id,
  products.product_id,
  order_items_2nf.quantity,
  order_items_2nf.unit_price
FROM staging.order_items_2nf
JOIN products
  ON products.org_id = 'org_demo'
 AND products.name = order_items_2nf.product_name;
