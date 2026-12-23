import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { Client, type QueryResultRow } from "pg";

const testDatabaseValue = (env as unknown as Record<string, unknown>).TEST_DATABASE_URL;
if (typeof testDatabaseValue !== "string" || testDatabaseValue.trim() === "") {
  throw new Error(
    "TEST_DATABASE_URL is required in the test environment. Add it to .dev.vars or the environment.",
  );
}
const testDatabaseUrl = testDatabaseValue.trim();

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

describe("connector role", () => {
  it("is least-privilege and has no access to schema_migrations", async () => {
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

      const role = result.rows[0];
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
    } finally {
      await client.end().catch(() => {});
    }
  });
});
