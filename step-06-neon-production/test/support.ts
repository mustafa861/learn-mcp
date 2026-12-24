import { env } from "cloudflare:workers";
import { Client } from "pg";

export type TestClient = Client;

function requiredTestDatabaseUrl(): string {
  const value = (env as unknown as Record<string, unknown>).TEST_DATABASE_URL;
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(
      "TEST_DATABASE_URL is required in the test environment. Add it to .dev.vars or the environment.",
    );
  }
  return value.trim();
}

export const testEnv = env as Env;
export const testDatabaseUrl = requiredTestDatabaseUrl();

function requiredConnectorDatabaseUrl(): string {
  const direct = (env as unknown as Record<string, unknown>)
    .TEST_CONNECTOR_DATABASE_URL;
  if (typeof direct === "string" && direct.trim() !== "") {
    return direct.trim();
  }
  const value = testEnv.HYPERDRIVE?.connectionString;
  if (!value || value.trim() === "") {
    throw new Error(
      "TEST_CONNECTOR_DATABASE_URL is required for connector-role tests. Add it to .dev.vars or the environment.",
    );
  }
  return value.trim();
}

async function withClient<T>(
  connectionString: string,
  work: (client: TestClient) => Promise<T>,
): Promise<T> {
  const client = new Client({
    connectionString,
    application_name: "learn-mcp-step-06-test",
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

export async function withOwnerClient<T>(
  work: (client: TestClient) => Promise<T>,
): Promise<T> {
  return withClient(testDatabaseUrl, work);
}

export async function withConnectorClient<T>(
  work: (client: TestClient) => Promise<T>,
): Promise<T> {
  return withClient(requiredConnectorDatabaseUrl(), work);
}

export async function setTenant(client: TestClient, orgId: string): Promise<void> {
  await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
}

export async function withTenantClient<T>(
  connectionString: string,
  orgId: string | null,
  work: (client: TestClient) => Promise<T>,
  options: { readOnly?: boolean } = {},
): Promise<T> {
  return withClient(connectionString, async (client) => {
    await client.query(options.readOnly ? "BEGIN READ ONLY" : "BEGIN");
    try {
      if (orgId !== null) {
        await setTenant(client, orgId);
      }
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    }
  });
}

export async function withOwnerTenant<T>(
  orgId: string | null,
  work: (client: TestClient) => Promise<T>,
  options: { readOnly?: boolean } = {},
): Promise<T> {
  return withTenantClient(testDatabaseUrl, orgId, work, options);
}

export async function withConnectorTenant<T>(
  orgId: string | null,
  work: (client: TestClient) => Promise<T>,
  options: { readOnly?: boolean } = {},
): Promise<T> {
  return withTenantClient(requiredConnectorDatabaseUrl(), orgId, work, options);
}
