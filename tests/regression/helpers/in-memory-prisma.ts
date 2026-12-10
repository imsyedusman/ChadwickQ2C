/**
 * Isolated in-memory Prisma double for Phase 0 regression tests.
 * Zero network or production database access.
 */

export interface MockQuoteRow {
  quoteNumber: string;
  revision?: number;
  revisionGroupId?: string | null;
}

export function createInMemoryQuoteClient(existingQuotes: MockQuoteRow[]) {
  return {
    quote: {
      async findMany(args?: { where?: { quoteNumber?: { startsWith?: string } } }) {
        const prefix = args?.where?.quoteNumber?.startsWith;
        if (!prefix) return [...existingQuotes];
        return existingQuotes.filter((q) => q.quoteNumber.startsWith(prefix));
      },
    },
  };
}

export function assertIsolatedEnvironment(): void {
  if (process.env.Q2C_TEST_ISOLATED !== '1') {
    throw new Error('Regression tests must run with tests/regression/register-paths.js isolation guard.');
  }
  if (!process.env.DATABASE_URL?.includes('isolated-test-blocked')) {
    throw new Error('Unsafe DATABASE_URL detected in regression test environment.');
  }
}
