import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/tests/**/*.test.ts", "host/tests/**/*.test.ts", "extensions/shared/tests/**/*.test.ts"],
    environment: "node",
  },
});
