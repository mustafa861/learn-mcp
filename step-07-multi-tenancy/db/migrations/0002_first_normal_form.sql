-- First normal form: one product per row, with no repeating group in a cell.
CREATE TABLE staging.sales_1nf (
  sales_1nf_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id text NOT NULL,
  order_date date NOT NULL,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  customer_city text NOT NULL,
  product_name text NOT NULL,
  category_name text NOT NULL,
  unit_price numeric(10, 2) NOT NULL,
  quantity integer NOT NULL,
  UNIQUE (order_id, product_name),
  CHECK (product_name <> ''),
  CHECK (position('@' in customer_email) > 1),
  CHECK (unit_price >= 0),
  CHECK (quantity > 0)
);

INSERT INTO staging.sales_1nf (
  order_id,
  order_date,
  customer_name,
  customer_email,
  customer_city,
  product_name,
  category_name,
  unit_price,
  quantity
)
SELECT
  order_id,
  order_date,
  customer_name,
  customer_email,
  customer_city,
  trim(product.product_name),
  category_name,
  unit_price,
  quantity
FROM staging.flat_sales
CROSS JOIN LATERAL unnest(string_to_array(product_names, ';')) AS product(product_name);

CREATE INDEX sales_1nf_order_idx ON staging.sales_1nf (order_id);
