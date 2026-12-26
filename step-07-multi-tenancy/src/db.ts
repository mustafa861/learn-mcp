import { Client } from "pg";

export type DbClient = Client;

type DatabaseEnv = Pick<Env, "HYPERDRIVE">;

export type TenantContext = {
  orgId: string;
};

export async function withDatabase<T>(
  env: DatabaseEnv,
  work: (client: DbClient) => Promise<T>,
): Promise<T> {
  const connectionString = env.HYPERDRIVE?.connectionString;
  if (!connectionString) {
    throw new Error("Database connection is not configured.");
  }

  const client = new Client({
    connectionString,
    application_name: "learn-mcp-step-06",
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

export async function forTenant<T>(
  env: DatabaseEnv,
  ctx: TenantContext,
  work: (client: DbClient) => Promise<T>,
  options: { readOnly?: boolean } = {},
): Promise<T> {
  if (typeof ctx.orgId !== "string" || ctx.orgId.trim() === "") {
    throw new Error("Tenant context is required.");
  }

  return withDatabase(env, async (client) => {
    await client.query(options.readOnly ? "BEGIN READ ONLY" : "BEGIN");
    try {
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [
        ctx.orgId,
      ]);
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    }
  });
}
