import { builtinModules } from "node:module";
import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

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
      wrangler: {
        configPath: "./wrangler.toml",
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
