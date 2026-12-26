import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;

const DEFAULT_MIGRATIONS_DIR = fileURLToPath(new URL("../db/migrations/", import.meta.url));
const LOCK_KEY = "learn_mcp_step_06_migrations";

function safeMessage(error, connectionString) {
  const message = error instanceof Error ? error.message : String(error);
  return connectionString ? message.split(connectionString).join("[redacted]") : message;
}

async function readMigrations(migrationsDir) {
  const files = (await readdir(migrationsDir))
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .sort();

  if (files.length === 0) {
    throw new Error(`No migration files found in ${migrationsDir}`);
  }

  return Promise.all(
    files.map(async (version) => {
      const sql = await readFile(path.join(migrationsDir, version), "utf8");
      return {
        version,
        sql,
        checksum: createHash("sha256").update(sql).digest("hex"),
      };
    }),
  );
}

export async function runMigrations({
  connectionString,
  migrationsDir = DEFAULT_MIGRATIONS_DIR,
} = {}) {
  if (!connectionString) {
    throw new Error("A database connection string is required");
  }

  const migrations = await readMigrations(migrationsDir);
  const client = new Client({ connectionString });
  client.on("error", () => {
    // The awaiting query reports the failure; keep the process from crashing.
  });

  try {
    await client.connect();

    let locked = false;
    const applied = [];
    const skipped = [];

    try {
      await client.query("SELECT pg_advisory_lock(hashtext($1))", [LOCK_KEY]);
      locked = true;

      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version text PRIMARY KEY,
          checksum text NOT NULL,
          applied_at timestamptz NOT NULL DEFAULT now()
        )
      `);

      const result = await client.query(
        "SELECT version, checksum FROM schema_migrations ORDER BY version",
      );
      const existing = new Map(result.rows.map((row) => [row.version, row.checksum]));

      for (const migration of migrations) {
        const previousChecksum = existing.get(migration.version);
        if (previousChecksum) {
          if (previousChecksum !== migration.checksum) {
            throw new Error(
              `Migration ${migration.version} changed after it was applied. Add a new migration.`,
            );
          }
          skipped.push(migration.version);
          continue;
        }

        await client.query("BEGIN");
        try {
          await client.query(migration.sql);
          await client.query(
            "INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)",
            [migration.version, migration.checksum],
          );
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK").catch(() => {});
          throw error;
        }

        applied.push(migration.version);
      }
    } finally {
      if (locked) {
        await client.query("SELECT pg_advisory_unlock(hashtext($1))", [LOCK_KEY]).catch(() => {});
      }
    }

    return { applied, skipped };
  } finally {
    await client.end().catch(() => {});
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const connectionString = process.env.DATABASE_URL_DIRECT || "";
  try {
    if (!connectionString) {
      throw new Error("DATABASE_URL_DIRECT is required");
    }
    const { applied, skipped } = await runMigrations({ connectionString });
    console.log(`Migrations applied: ${applied.length}; skipped: ${skipped.length}.`);
  } catch (error) {
    console.error(`Migration failed: ${safeMessage(error, connectionString)}`);
    process.exitCode = 1;
  }
}
