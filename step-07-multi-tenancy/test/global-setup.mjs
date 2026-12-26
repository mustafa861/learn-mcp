import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { runMigrations } from "../scripts/migrate.mjs";

const DEV_VARS_PATH = fileURLToPath(new URL("../.dev.vars", import.meta.url));

function parseDevVars(text) {
  const vars = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    vars[key] = value;
  }
  return vars;
}

async function readDevVars() {
  try {
    return parseDevVars(await readFile(DEV_VARS_PATH, "utf8"));
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return {};
    }
    throw error;
  }
}

function redact(message, connectionString) {
  const withoutExact = connectionString
    ? message.split(connectionString).join("[redacted]")
    : message;
  return withoutExact.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted connection string]");
}

export default async function setup() {
  const fileVars = await readDevVars();
  const testUrl = (process.env.TEST_DATABASE_URL || fileVars.TEST_DATABASE_URL || "").trim();
  const protectedUrls = [
    process.env.DATABASE_URL,
    fileVars.DATABASE_URL,
    process.env.DATABASE_URL_DIRECT,
    fileVars.DATABASE_URL_DIRECT,
  ]
    .map((value) => (value || "").trim())
    .filter(Boolean);

  if (!testUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for database tests. Add it to .dev.vars or the environment.",
    );
  }
  if (protectedUrls.includes(testUrl)) {
    throw new Error(
      "Refusing to run database tests: TEST_DATABASE_URL must not match DATABASE_URL or DATABASE_URL_DIRECT.",
    );
  }

  try {
    await runMigrations({ connectionString: testUrl });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not prepare the test database: ${redact(message, testUrl)}`);
  }
}
