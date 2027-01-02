import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [cloudflare()],
  resolve: {
    alias: {
      "zod/v4": fileURLToPath(
        new URL("./node_modules/zod/index.js", import.meta.url),
      ),
    },
  },
});
