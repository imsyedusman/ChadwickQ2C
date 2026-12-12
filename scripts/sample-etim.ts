/**
 * Controlled, read-only sample of Schneider ETIM data for attribute review. Reads at most ten exact references in one
 * catalogue request. Writes ETIM classification and feature definitions only, to a new private system-temp directory
 * outside Git. No prices, no other product data, no database access.
 *   node -r ts-node/register scripts/sample-etim.ts LC1D09M7 A9F44163
 */
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnvConfig } from '@next/env';
import { SchneiderClient, schneiderConfig } from '../lib/suppliers/schneider-client';
import { parseCatalogue } from '../lib/suppliers/schneider-response';

async function main() {
  const references = process.argv.slice(2);
  if (!references.length || references.length > 10) { console.error('Provide one to ten exact references.'); process.exitCode = 1; return; }
  loadEnvConfig(process.cwd());
  const captured: unknown[] = [];
  const client = new SchneiderClient({ ...schneiderConfig(), maxRetries: 1 }, {
    async fetch(input, init) {
      const response = await fetch(input, init);
      if (new URL(String(input)).pathname.endsWith('/products')) captured.push(await response.clone().json());
      return response;
    },
  });
  let parseError: string | null = null;
  try { await client.getProducts(references); } catch (error) { parseError = error instanceof Error ? error.message : 'FAILED'; }
  const products = captured.flatMap(body => {
    const root = body as { products?: unknown[]; items?: unknown[]; data?: unknown[] };
    return (root.products ?? root.items ?? root.data ?? (Array.isArray(body) ? body : [])) as Record<string, any>[];
  });
  // Which products does the production parser accept? Reports identifiers and the failing code only.
  const parsing = products.map(product => {
    const pid = String((product.identifiers as { manufacturerPID?: string } | undefined)?.manufacturerPID ?? '');
    try { parseCatalogue({ products: [product] }, [pid]); return `${pid}: parsed`; } catch (error) {
      // Name the top-level field whose removal lets the parser succeed. Field names only, never values.
      const culprits = Object.keys(product).filter(key => { try { parseCatalogue({ products: [{ ...product, [key]: undefined }] }, [pid]); return true; } catch { return false; } });
      return `${pid}: ${error instanceof Error ? error.message : 'FAILED'} (parser accepts it without: ${culprits.join(', ') || 'no single field'})`;
    }
  });
  console.log(parsing.join('\n'));
  const sample = products.map(product => ({
    reference: (product.identifiers as { manufacturerPID?: string } | undefined)?.manufacturerPID ?? null,
    topLevelKeys: Object.keys(product),
    etim: product.etim ?? [],
    // Stored-document shape as the synchronisation would write it, produced by the production parser.
    stored: (() => { try { const pid = String((product.identifiers as { manufacturerPID?: string })?.manufacturerPID ?? ''); return parseCatalogue({ products: [{ ...product, references: undefined }] }, [pid])[0].etim; } catch { return null; } })(),
  }));
  const directory = await mkdtemp(join(tmpdir(), 'q2c-etim-sample-'));
  await writeFile(join(directory, 'etim.json'), JSON.stringify(sample, null, 1), { mode: 0o600 });
  if (parseError) console.log(`Existing parser rejected the response: ${parseError}`);
  console.log(`Wrote ${sample.length} products to ${join(directory, 'etim.json')}`);
}
main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
