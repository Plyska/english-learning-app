import js from "@eslint/js";
import tseslint from "typescript-eslint";

const layers = ["shared", "entities", "features", "widgets", "pages", "app"];

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...layers.slice(0, -1).map((layer, index) => ({
    files: [`apps/web/src/${layer}/**/*.{ts,tsx}`],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: layers.slice(index + 1).map((higher) => `@/${higher}/**`),
              message: "Import from the same or a lower FSD layer.",
            },
          ],
        },
      ],
    },
  })),
);
