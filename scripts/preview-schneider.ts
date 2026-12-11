import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnvConfig } from '@next/env';
import { PrismaClient } from '@prisma/client';
import { runPreview } from '../lib/suppliers/reconciliation';
import { readPreviewSnapshot } from '../lib/suppliers/reconciliation-store';
import { SchneiderClient, schneiderConfig } from '../lib/suppliers/schneider-client';
import { SupplierApiError } from '../lib/suppliers/schneider-response';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const verifyPrice = args.includes('--verify-net-price');
  const references = args.filter(arg => arg !== '--verify-net-price');
  if (!references.length || references.length > 20 || references.some(ref => ref.startsWith('--'))) {
    console.error('Provide one to twenty exact product references and optionally --verify-net-price.');
    process.exitCode = 1;
    return;
  }

  loadEnvConfig(process.cwd());
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  const db = new PrismaClient({ log: [] });
  try {
    const config = { manufacturerKey: 'schneider-electric', verifiedNames: ['Schneider Electric', 'schneider electric'] };
    const baseline = await readPreviewSnapshot(db, references, config);
    const transport = { token: 0, catalogue: 0, netPrice: 0 };
    const client = new SchneiderClient({ ...schneiderConfig(), maxRetries: 1 }, {
      fetch(input, init) {
        const pathname = new URL(String(input)).pathname;
        if (pathname === '/token') transport.token++;
        else if (pathname.endsWith('/products')) transport.catalogue++;
        else transport.netPrice++;
        return fetch(input, init);
      },
    });
    const preview = await runPreview(references, client, async scope => {
      const latest = await readPreviewSnapshot(db, scope, config);
      if (latest.manufacturerId !== baseline.manufacturerId) throw new Error('MANUFACTURER_IDENTITY_CHANGED');
      return latest.snapshot;
    }, { manufacturerId: baseline.manufacturerId, signal: controller.signal });

    let priceCheck: { status: string; currency?: string; unverifiedTax?: boolean; verifiedUom?: boolean } = { status: 'skipped' };
    const sample = preview.entries.find(entry => entry.status === 'matched');
    if (verifyPrice && sample && preview.summary.complete && !controller.signal.aborted) {
      try {
        const price = await client.getNetPrice(sample.reference, 1, { signal: controller.signal });
        priceCheck = {
          status: 'verified', currency: price.currency, unverifiedTax: price.taxTreatment === 'UNVERIFIED',
          verifiedUom: price.unitOfMeasure !== null,
        };
      } catch (error) {
        priceCheck = { status: error instanceof SupplierApiError ? error.code : 'FAILED' };
      }
    }
    const directory = await mkdtemp(join(tmpdir(), 'q2c-supplier-preview-'));
    const path = join(directory, 'reconciliation.json');
    await writeFile(path, JSON.stringify({ preview, transport, priceCheck }, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    console.info(JSON.stringify({ ...preview.summary, transport, priceCheck, privateReport: path }, null, 2));
    if (!preview.summary.complete || (verifyPrice && priceCheck.status !== 'verified')) process.exitCode = 2;
  } finally {
    process.off('SIGINT', stop);
    await db.$disconnect();
  }
}

void main().catch(error => {
  console.error(error instanceof SupplierApiError ? error.code : 'SUPPLIER_PREVIEW_FAILED');
  process.exitCode = 1;
});
