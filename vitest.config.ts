import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/tests/**/*.test.ts", "extensions/shared/tests/**/*.test.ts"],
    environment: "node",
  },
});
