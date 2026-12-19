Live /mcp URL: https://learn-mcp-step-05.muhammadmustafa07.workers.dev/mcp

# Step 05: Relational databases

Practice: 1 _, 2 _, 3 _, 4 _, 5 _, 6 _, 7 _, 8 _, 9 _, 10 _, 11 _, 12 _, 13 _, 14 _, 15 _

## What changed

The KV notes tools are replaced by sales data in Neon Postgres. D1 stays for auth only. Every table row belongs to a company through `org_id` from step 4.

## Normalization walkthrough

### Starting point: `staging.flat_sales` (migration 0001)

One flat table, one row per order. Columns: order_id, order_date, customer_name, customer_email, customer_city, product_names, category_name, unit_price, quantity.

Problems: several products sit in one cell (`product_names`), and a customer's details repeat on every order. One customer (Bluebird Retail) appears with two cities.

### 1NF (migration 0002)

Rule: one value per cell, no repeating groups.

Broken column: `product_names`, which holds a `;` separated list.

Fix: `unnest(string_to_array(product_names, ';'))` turns each product into its own row in `staging.sales_1nf`. `UNIQUE (order_id, product_name)` stops duplicate lines.

### 2NF (migration 0003)

Rule: with a composite key, every other column must depend on the whole key.

The key is `(order_id, product_name)`. Two groups of columns depend on only part of it:

- `order_date`, `customer_*` depend only on `order_id`, so they move to `orders_2nf`.
- `category_name`, `list_price` depend only on `product_name`, so they move to `products_2nf`.

`order_items_2nf` keeps only `quantity` and `unit_price`, which depend on both parts, with foreign keys to the two new tables.

### 3NF (migration 0004)

Rule: a non-key column must depend on the key, not on another non-key column.

- `customer_name`, `customer_email`, `customer_city` depend on the customer, not on the order. They move to `customers`.
- `category_name` depends on the category, not on the product. It moves to `categories`.

Final tables: `categories`, `customers`, `products`, `orders`, `order_items`.

Multi-company design: `org_id` is in every primary key and every foreign key, for example `PRIMARY KEY (org_id, order_id)` and `FOREIGN KEY (org_id, customer_id)`. So no row can point at another company's row. NOT NULL, CHECK and UNIQUE constraints guard the data.

The Bluebird fix: the demo had one customer with two cities. `customers` keeps one row per email, with the city from the latest order.

`unit_price` stays on `order_items` on purpose. It is the price at the time of sale. `products.list_price` is the current catalog price and can change later.

The sample data is loaded under the demo company `org_demo`. `scripts/seed.mjs --org <orgId>` copies it into my own company so my signed-in account sees it.

## ER diagram

```mermaid
erDiagram
  categories ||--o{ products : "has"
  customers ||--o{ orders : "places"
  orders ||--o{ order_items : "contains"
  products ||--o{ order_items : "sold as"

  categories {
    text org_id PK
    text category_id PK
    text name
  }
  customers {
    text org_id PK
    text customer_id PK
    text name
    text email
    text city
  }
  products {
    text org_id PK
    text product_id PK
    text name
    text category_id FK
    numeric list_price
  }
  orders {
    text org_id PK
    text order_id PK
    text customer_id FK
    date order_date
  }
  order_items {
    text org_id PK
    text order_id PK
    text product_id PK
    int quantity
    numeric unit_price
  }
```

## Reflection

1. What I learned: how to normalize a messy spreadsheet step by step (1NF, 2NF, 3NF), and to keep `org_id` in every key so one company can never touch another company's rows.
2. What was hard and how I got past it: ChatGPT showed no data because it was signed in with a different account, so I found its workspace in D1 and seeded it; the schema and business tools only showed names and 3 rows, so I changed them to show all columns and all rows.
3. What I will learn next on my own: how to use Hyperdrive and row-level security to keep the database fast and safe in production.
