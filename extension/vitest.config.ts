import { defineConfig } from "vitest/config";

export default defineConfig({
  // Tests run with the values of a development build (see scripts/build.mjs).
  define: {
    __SBC_BUILD_MODE__: JSON.stringify("development"),
    __SBC_DEFAULT_BACKEND_URL__: JSON.stringify("http://localhost:3000"),
  },
  // Without this Vitest replaces CSS with an empty string, even `?raw`
  // imports; the layout tests read the stylesheets as text.
  test: { css: true },
});
