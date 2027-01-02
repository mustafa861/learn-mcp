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
        id: "5633d1a4-bb66-4968-b49c-b98aea425a34",
      }),
      HYPERDRIVE: bindings.hyperdrive({
        id: "001ade05b0894e878a7c92497f2a8a62",
      }),
    },
  },
});
