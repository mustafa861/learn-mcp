import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "learn-mcp-step-07",
    compatibilityDate: "2026-12-19",
    entrypoint: "src/index.ts",
    observability: {
      enabled: true,
    },
    env: {
      BETTER_AUTH_URL: bindings.text(
        "https://learn-mcp-step-07.muhammadmustafa07.workers.dev",
      ),
      BETTER_AUTH_SECRET: bindings.secret(),
      DB: bindings.d1({
        name: "learn-mcp-step-07-auth",
        id: "REPLACE_WITH_LEARN_MCP_STEP_07_D1_DATABASE_ID",
      }),
      HYPERDRIVE: bindings.hyperdrive({
        id: "REPLACE_WITH_LEARN_MCP_STEP_07_HYPERDRIVE_ID",
      }),
    },
  },
});
