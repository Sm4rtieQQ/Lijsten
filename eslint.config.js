import js from "@eslint/js";
import tseslint from "typescript-eslint";
import pluginVue from "eslint-plugin-vue";
import prettier from "eslint-config-prettier";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "dist-ssr/**",
      "coverage/**",
      "android/**",
      "node_modules/**",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  pluginVue.configs["flat/recommended"],
  {
    files: ["**/*.vue"],
    languageOptions: {
      parserOptions: { parser: tseslint.parser },
    },
  },
  {
    rules: {
      // vue-tsc already checks undefined names (incl. DOM types); typescript-eslint advises turning this off.
      "no-undef": "off",
    },
  },
  {
    // Small test-helper components share one spec file.
    files: ["**/*.spec.ts"],
    rules: { "vue/one-component-per-file": "off" },
  },
  {
    // Service worker is plain browser JS: give it the worker globals.
    files: ["public/sw.js"],
    languageOptions: {
      sourceType: "script",
      globals: {
        self: "readonly",
        caches: "readonly",
        fetch: "readonly",
        URL: "readonly",
        clients: "readonly",
      },
    },
    rules: { "no-undef": "error" },
  },
  // Must be last: switches off layout rules that Prettier owns.
  prettier,
);
