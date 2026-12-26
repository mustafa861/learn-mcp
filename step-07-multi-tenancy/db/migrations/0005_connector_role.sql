-- Least-privilege role for the Worker. No password is stored here:
-- set it by hand in the Neon SQL editor after this migration runs.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'learn_mcp_connector') THEN
    CREATE ROLE learn_mcp_connector
      LOGIN
      NOBYPASSRLS
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE;
  ELSE
    ALTER ROLE learn_mcp_connector
      WITH LOGIN
      NOBYPASSRLS
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE;
  END IF;
END;
$$;

REVOKE ALL PRIVILEGES ON SCHEMA public, staging FROM learn_mcp_connector;
GRANT USAGE ON SCHEMA public, staging TO learn_mcp_connector;

REVOKE ALL PRIVILEGES ON TABLE
  public.categories,
  public.customers,
  public.products,
  public.orders,
  public.order_items,
  public.schema_migrations,
  staging.flat_sales,
  staging.sales_1nf,
  staging.orders_2nf,
  staging.products_2nf,
  staging.order_items_2nf
FROM learn_mcp_connector;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.categories,
  public.customers,
  public.products,
  public.orders,
  public.order_items
TO learn_mcp_connector;

GRANT SELECT ON TABLE
  staging.flat_sales,
  staging.sales_1nf,
  staging.orders_2nf,
  staging.products_2nf,
  staging.order_items_2nf
TO learn_mcp_connector;
