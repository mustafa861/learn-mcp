-- Second normal form: separate order facts, product facts, and the line facts that depend on both.
CREATE TABLE staging.orders_2nf (
  order_id text PRIMARY KEY,
  order_date date NOT NULL,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  customer_city text NOT NULL,
  CHECK (position('@' in customer_email) > 1)
);

CREATE TABLE staging.products_2nf (
  product_name text PRIMARY KEY,
  category_name text NOT NULL,
  list_price numeric(10, 2) NOT NULL,
  CHECK (product_name <> ''),
  CHECK (category_name <> ''),
  CHECK (list_price >= 0)
);

CREATE TABLE staging.order_items_2nf (
  order_id text NOT NULL,
  product_name text NOT NULL,
  quantity integer NOT NULL,
  unit_price numeric(10, 2) NOT NULL,
  PRIMARY KEY (order_id, product_name),
  CHECK (quantity > 0),
  CHECK (unit_price >= 0),
  FOREIGN KEY (order_id) REFERENCES staging.orders_2nf (order_id),
  FOREIGN KEY (product_name) REFERENCES staging.products_2nf (product_name)
);

INSERT INTO staging.orders_2nf (
  order_id,
  order_date,
  customer_name,
  customer_email,
  customer_city
)
SELECT DISTINCT ON (order_id)
  order_id,
  order_date,
  customer_name,
  customer_email,
  customer_city
FROM staging.sales_1nf
ORDER BY order_id;

INSERT INTO staging.products_2nf (product_name, category_name, list_price)
SELECT DISTINCT product_name, category_name, unit_price
FROM staging.sales_1nf;

INSERT INTO staging.order_items_2nf (order_id, product_name, quantity, unit_price)
SELECT order_id, product_name, quantity, unit_price
FROM staging.sales_1nf;
