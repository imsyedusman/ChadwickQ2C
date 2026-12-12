/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS loader hook, run by node before TypeScript is registered */
/**
 * Phase 0 Regression Test Preload Hook
 *
 * 1. Enforces strict production-write isolation by overriding DATABASE_URL
 *    before any application module or PrismaClient can load.
 * 2. Resolves TypeScript `@/*` path aliases to the repository root for ts-node.
 */
const path = require('path');
const Module = require('module');

// Hard isolation guard: prevent any accidental connection or write to production DB
process.env.Q2C_TEST_ISOLATED = '1';
if (process.env.TEST_DATABASE_URL && process.env.TEST_DATABASE_URL.includes('q2c_test')) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
} else {
  process.env.DATABASE_URL = 'postgresql://isolated-test-blocked:5432/q2c_no_prod_writes';
}

const repoRoot = path.resolve(__dirname, '..', '..');
process.env.TS_NODE_PROJECT = path.join(repoRoot, 'tsconfig.test.json');
const originalResolveFilename = Module._resolveFilename;

Module._resolveFilename = function (request, parent, isMain, options) {
  if (typeof request === 'string' && request.startsWith('@/')) {
    const mapped = path.join(repoRoot, request.slice(2));
    return originalResolveFilename.call(this, mapped, parent, isMain, options);
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};
