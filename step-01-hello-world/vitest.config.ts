import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

export default defineConfig({
  plugins: [
    cloudflareTest({
      configPath: "./wrangler.toml",
    }),
  ],
  test: {
    globals: true,
  },
});
