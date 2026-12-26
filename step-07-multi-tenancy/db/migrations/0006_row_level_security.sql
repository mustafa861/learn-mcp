-- Row-level security: every business row is visible and writable only when the
-- transaction's company matches its org_id. FORCE also applies this to the
-- table owner, so seeding and maintenance code must set the same company.

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.categories FORCE ROW LEVEL SECURITY;
ALTER TABLE public.customers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.products FORCE ROW LEVEL SECURITY;
ALTER TABLE public.orders FORCE ROW LEVEL SECURITY;
ALTER TABLE public.order_items FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON public.categories;
CREATE POLICY tenant_isolation ON public.categories
  FOR ALL
  TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS tenant_isolation ON public.customers;
CREATE POLICY tenant_isolation ON public.customers
  FOR ALL
  TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS tenant_isolation ON public.products;
CREATE POLICY tenant_isolation ON public.products
  FOR ALL
  TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS tenant_isolation ON public.orders;
CREATE POLICY tenant_isolation ON public.orders
  FOR ALL
  TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS tenant_isolation ON public.order_items;
CREATE POLICY tenant_isolation ON public.order_items
  FOR ALL
  TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

-- Row-level security does not apply to TRUNCATE, and functions default to
-- EXECUTE for PUBLIC. Take those routes away from both roles, and never grant
-- the connector access to views or materialized views that could run with the
-- owner's rights. Later grants can still be added deliberately when a view is
-- security_invoker and reviewed.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public, staging
  FROM PUBLIC, learn_mcp_connector;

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

REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public, staging
  FROM PUBLIC, learn_mcp_connector, CURRENT_USER;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public, staging
  FROM PUBLIC, learn_mcp_connector;

ALTER DEFAULT PRIVILEGES IN SCHEMA public, staging
  REVOKE ALL ON TABLES FROM PUBLIC, learn_mcp_connector;

ALTER DEFAULT PRIVILEGES IN SCHEMA public, staging
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, learn_mcp_connector;
