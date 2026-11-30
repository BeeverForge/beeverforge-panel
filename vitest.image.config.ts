// The tests of the panel's image (`npm run test:image`): they need Docker, so `npm test` does not
// run them.
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "node",
    include: ["image/**/*.test.ts"],
    globalSetup: "image/setup.ts",
    // One test stops the core every other test speaks to.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
