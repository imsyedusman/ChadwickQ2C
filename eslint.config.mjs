import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Non-runtime clutter & ad-hoc scripts
    "scratch/**",
    "tmp/**",
    "scripts/**",
    "debug-*.ts",
    "debug-*.js",
    "debug_*.js",
    "script_*.ts",
    "verify-*.ts",
    "verify-*.js",
    "diagnose.ts",
    "scratch-test.ts",
    "test-sync.ts",
    "find-catalog-item.ts",
  ]),
]);

export default eslintConfig;
