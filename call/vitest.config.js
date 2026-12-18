import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "happy-dom",
    globals: true,
    passWithNoTests: true,
    // the example plugins are packages of their own, with their own tests
    exclude: [...configDefaults.exclude, "example-plugins/**"],
    // solid and its store resolved by vite alike (browser, dev), not one by node
    server: { deps: { inline: [/solid-js/] } },
  },
  resolve: {
    conditions: ["development", "browser"],
  },
});
