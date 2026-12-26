import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { Client, type QueryResultRow } from "pg";
import { isTenantPolicyExpression } from "./rls-checks.js";

const testDatabaseValue = (env as unknown as Record<string, unknown>).TEST_DATABASE_URL;
if (typeof testDatabaseValue !== "string" || testDatabaseValue.trim() === "") {
  throw new Error(
    "TEST_DATABASE_URL is required in the test environment. Add it to .dev.vars or the environment.",
  );
}
const testDatabaseUrl = testDatabaseValue.trim();

const businessTables = [
  "categories",
  "customers",
  "products",
  "orders",
  "order_items",
] as const;

type ConnectorRoleRow = QueryResultRow & {
  rolbypassrls: boolean;
  rolsuper: boolean;
  rolcreatedb: boolean;
  rolcreaterole: boolean;
  is_member_of_neon_superuser: boolean;
  can_create_public: boolean;
  can_create_staging: boolean;
  can_select_schema_migrations: boolean;
  can_insert_schema_migrations: boolean;
  can_update_schema_migrations: boolean;
  can_delete_schema_migrations: boolean;
  can_truncate_schema_migrations: boolean;
  can_reference_schema_migrations: boolean;
  can_trigger_schema_migrations: boolean;
};

type TableSecurityRow = QueryResultRow & {
  table_name: string;
  rls_enabled: boolean;
  rls_forced: boolean;
};

type PolicyRow = QueryResultRow & {
  tablename: string;
  policyname: string;
  cmd: string;
  roles: string[];
  qual: string | null;
  with_check: string | null;
};

type TruncateRow = QueryResultRow & {
  schema_name: string;
  table_name: string;
  connector_truncate: boolean;
  owner_truncate: boolean;
};

type UnsafeFunctionRow = QueryResultRow & {
  signature: string;
};

type UnsafeRelationRow = QueryResultRow & {
  relation_name: string;
};

async function withDatabaseClient<T>(
  work: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client({
    connectionString: testDatabaseUrl,
    application_name: "learn-mcp-step-06-connector-role-test",
    connectionTimeoutMillis: 10_000,
  });
  client.on("error", () => {
    // The awaiting query reports the failure; this listener prevents an unhandled event.
  });

  try {
    await client.connect();
    return await work(client);
  } finally {
    await client.end().catch(() => {});
  }
}

describe("connector role", () => {
  it("is least-privilege and has no access to schema_migrations", async () => {
    const role = await withDatabaseClient(async (client) => {
      const result = await client.query<ConnectorRoleRow>(`
        SELECT
          r.rolbypassrls,
          r.rolsuper,
          r.rolcreatedb,
          r.rolcreaterole,
          EXISTS (
            SELECT 1
            FROM pg_auth_members AS membership
            JOIN pg_roles AS granted_role
              ON granted_role.oid = membership.roleid
            WHERE membership.member = r.oid
              AND granted_role.rolname = 'neon_superuser'
          ) AS is_member_of_neon_superuser,
          has_schema_privilege(r.oid, 'public', 'CREATE') AS can_create_public,
          has_schema_privilege(r.oid, 'staging', 'CREATE') AS can_create_staging,
          has_table_privilege(r.oid, 'public.schema_migrations', 'SELECT') AS can_select_schema_migrations,
          has_table_privilege(r.oid, 'public.schema_migrations', 'INSERT') AS can_insert_schema_migrations,
          has_table_privilege(r.oid, 'public.schema_migrations', 'UPDATE') AS can_update_schema_migrations,
          has_table_privilege(r.oid, 'public.schema_migrations', 'DELETE') AS can_delete_schema_migrations,
          has_table_privilege(r.oid, 'public.schema_migrations', 'TRUNCATE') AS can_truncate_schema_migrations,
          has_table_privilege(r.oid, 'public.schema_migrations', 'REFERENCES') AS can_reference_schema_migrations,
          has_table_privilege(r.oid, 'public.schema_migrations', 'TRIGGER') AS can_trigger_schema_migrations
        FROM pg_roles AS r
        WHERE r.rolname = 'learn_mcp_connector'
      `);
      return result.rows[0];
    });

    if (!role) {
      throw new Error(
        "Role learn_mcp_connector was not found. Apply migration 0005_connector_role.sql first.",
      );
    }

    expect(role).toMatchObject({
      rolbypassrls: false,
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: false,
      is_member_of_neon_superuser: false,
      can_create_public: false,
      can_create_staging: false,
      can_select_schema_migrations: false,
      can_insert_schema_migrations: false,
      can_update_schema_migrations: false,
      can_delete_schema_migrations: false,
      can_truncate_schema_migrations: false,
      can_reference_schema_migrations: false,
      can_trigger_schema_migrations: false,
    });
  });

  it("has forced row-level security and tenant policies on every business table", async () => {
    const { tables, policies } = await withDatabaseClient(async (client) => {
      const tableResult = await client.query<TableSecurityRow>(
        `SELECT
           relation.relname AS table_name,
           relation.relrowsecurity AS rls_enabled,
           relation.relforcerowsecurity AS rls_forced
         FROM pg_class AS relation
         JOIN pg_namespace AS namespace
           ON namespace.oid = relation.relnamespace
         WHERE namespace.nspname = 'public'
           AND relation.relname = ANY($1::text[])
         ORDER BY relation.relname`,
        [businessTables],
      );
      const policyResult = await client.query<PolicyRow>(
        `SELECT
           tablename,
           policyname,
           cmd,
           roles,
           qual,
           with_check
         FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = ANY($1::text[])
         ORDER BY tablename, policyname`,
        [businessTables],
      );
      return { tables: tableResult.rows, policies: policyResult.rows };
    });

    expect(tables.map((table) => table.table_name)).toEqual([...businessTables].sort());
    for (const table of tables) {
      expect(table, table.table_name).toMatchObject({
        rls_enabled: true,
        rls_forced: true,
      });
    }

    for (const tableName of businessTables) {
      const tablePolicies = policies.filter(
        (policy) => policy.tablename === tableName,
      );
      expect(tablePolicies.length, tableName).toBeGreaterThan(0);
      for (const policy of tablePolicies) {
        expect(policy.cmd, `${tableName}.${policy.policyname}`).toBe("ALL");
        expect(policy.roles, `${tableName}.${policy.policyname}`).toContain("public");
        expect(isTenantPolicyExpression(policy.qual), `${tableName}.${policy.policyname} USING`).toBe(true);
        expect(
          isTenantPolicyExpression(policy.with_check),
          `${tableName}.${policy.policyname} WITH CHECK`,
        ).toBe(true);
      }
    }
  });

  it("blocks TRUNCATE and keeps unsafe functions, views and materialized views out of reach", async () => {
    const truncateRows = await withDatabaseClient(async (client) => {
      const result = await client.query<TruncateRow>(`
        SELECT
          namespace.nspname AS schema_name,
          relation.relname AS table_name,
          has_table_privilege('learn_mcp_connector', relation.oid, 'TRUNCATE') AS connector_truncate,
          has_table_privilege(current_user, relation.oid, 'TRUNCATE') AS owner_truncate
        FROM pg_class AS relation
        JOIN pg_namespace AS namespace
          ON namespace.oid = relation.relnamespace
        WHERE namespace.nspname IN ('public', 'staging')
          AND relation.relkind = 'r'
        ORDER BY namespace.nspname, relation.relname
      `);
      return result.rows;
    });

    expect(truncateRows.length).toBeGreaterThan(0);
    for (const row of truncateRows) {
      expect(row, `${row.schema_name}.${row.table_name}`).toMatchObject({
        connector_truncate: false,
        owner_truncate: false,
      });
    }

    const { unsafeFunctions, unsafeRelations } = await withDatabaseClient(
      async (client) => {
        const functionResult = await client.query<UnsafeFunctionRow>(`
          SELECT function.oid::regprocedure::text AS signature
          FROM pg_proc AS function
          JOIN pg_namespace AS namespace
            ON namespace.oid = function.pronamespace
          WHERE namespace.nspname IN ('public', 'staging')
            AND function.prosecdef
            AND has_function_privilege('learn_mcp_connector', function.oid, 'EXECUTE')
          ORDER BY signature
        `);
        const relationResult = await client.query<UnsafeRelationRow>(`
          SELECT
            namespace.nspname || '.' || relation.relname AS relation_name
          FROM pg_class AS relation
          JOIN pg_namespace AS namespace
            ON namespace.oid = relation.relnamespace
          WHERE namespace.nspname IN ('public', 'staging')
            AND relation.relkind IN ('v', 'm')
            AND has_table_privilege('learn_mcp_connector', relation.oid, 'SELECT')
            AND (
              relation.relkind = 'm'
              OR NOT EXISTS (
                SELECT 1
                FROM unnest(COALESCE(relation.reloptions, ARRAY[]::text[])) AS opt(value)
                WHERE opt.value ~* '^security_invoker\\s*=\\s*(true|on|1)$'
              )
            )
          ORDER BY relation_name
        `);
        return {
          unsafeFunctions: functionResult.rows,
          unsafeRelations: relationResult.rows,
        };
      },
    );

    expect(unsafeFunctions).toEqual([]);
    expect(unsafeRelations).toEqual([]);
  });
});
