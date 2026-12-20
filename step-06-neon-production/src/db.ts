import { Client } from "pg";

export type DbClient = Client;

export async function withDatabase<T>(
  env: Env,
  work: (client: DbClient) => Promise<T>,
): Promise<T> {
  const connectionString = env.DATABASE_URL;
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
