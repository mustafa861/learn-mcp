import { readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

const HYPERDRIVE_ENV =
  "CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE";

function readDevVars(): Record<string, string> {
  try {
    const vars: Record<string, string> = {};
    const text = readFileSync(
      fileURLToPath(new URL("./.dev.vars", import.meta.url)),
      "utf8",
    );
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const separator = line.indexOf("=");
      if (separator <= 0) continue;
      let value = line.slice(separator + 1).trim();
      if (
        value.length >= 2 &&
        ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'")))
      ) {
        value = value.slice(1, -1);
      }
      vars[line.slice(0, separator).trim()] = value;
    }
    return vars;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

const devVars = readDevVars();
const hyperdriveConnectionString = [
  process.env[HYPERDRIVE_ENV],
  process.env.TEST_CONNECTOR_DATABASE_URL,
  devVars.TEST_CONNECTOR_DATABASE_URL,
  process.env.TEST_DATABASE_URL,
  devVars.TEST_DATABASE_URL,
]
  .map((value) => value?.trim())
  .find(Boolean);

const protectedDatabaseUrls = [
  process.env.DATABASE_URL,
  devVars.DATABASE_URL,
  process.env.DATABASE_URL_DIRECT,
  devVars.DATABASE_URL_DIRECT,
]
  .map((value) => value?.trim())
  .filter((value): value is string => Boolean(value));

if (
  hyperdriveConnectionString &&
  protectedDatabaseUrls.includes(hyperdriveConnectionString)
) {
  throw new Error(
    "Refusing to run tests: the local Hyperdrive connection string must not match DATABASE_URL or DATABASE_URL_DIRECT.",
  );
}

if (hyperdriveConnectionString) {
  process.env[HYPERDRIVE_ENV] = hyperdriveConnectionString;
}

const testBindings: Record<string, string> = {};
for (const name of ["TEST_DATABASE_URL", "TEST_CONNECTOR_DATABASE_URL"]) {
  const value = (process.env[name] || devVars[name] || "").trim();
  if (value) testBindings[name] = value;
}

const nodeBuiltins = [
  ...new Set(
    builtinModules.flatMap((name) => {
      const bare = name.startsWith("node:") ? name.slice(5) : name;
      return [bare, `node:${bare}`];
    }),
  ),
];

export default defineConfig({
  plugins: [
    cloudflareTest({
      config: true,
      miniflare: {
        bindings: testBindings,
      },
    }),
  ],
  test: {
    hookTimeout: 60_000,
    testTimeout: 60_000,
    deps: {
      optimizer: {
        ssr: {
          enabled: true,
          include: ["pg"],
          rolldownOptions: {
            external: nodeBuiltins,
          },
        },
      },
    },
    globals: true,
    globalSetup: ["./test/global-setup.mjs"],
  },
});
