import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Prisma, type PrismaClient } from '@prisma/client';
import { schneiderManufacturer } from '../catalogue-brands';
import { assertFreshPreview, type makePreview } from './reconciliation';
import { readSnapshotInTransaction } from './reconciliation-store';
import { metadataEvidence, metadataGroups, selectedMetadata, type MetadataGroup } from './sync-metadata';
import type { SupplierProductDetail } from './schneider-response';
import { ensureManufacturer, ensureSupplier } from './shared-records';

type Preview = ReturnType<typeof makePreview>;
type Policy = Prisma.CatalogueProductTextPolicyCreateManyInput;
const supplierKey = 'schneider-electric';
const ttl = 10 * 60_000;
const tickets = new Map<string, {
  actor: string; expires: number; preview: Preview; products: readonly SupplierProductDetail[]; cancellation: AbortController;
  knownTargets?: ReadonlySet<string>;
}>();

export const retentionEnabled = () => process.env.SCHNEIDER_METADATA_RETENTION_APPROVED === 'true';

/** `knownTargets` are catalogue references a relationship may point at, beyond those in the same preview. */
export function issueTicket(actor: string, preview: Preview, products: readonly SupplierProductDetail[], knownTargets?: ReadonlySet<string>) {
  if (!preview.summary.complete || !retentionEnabled() || !preview.entries.some(entry => (entry.status === 'matched' || entry.status === 'new-candidate'))) return;
  const now = Date.now();
  for (const [id, ticket] of tickets) if (ticket.expires <= now) tickets.delete(id);
  if (tickets.size >= 64) tickets.delete(tickets.keys().next().value!);
  const id = randomUUID();
  tickets.set(id, { actor, preview, products, knownTargets, expires: now + ttl, cancellation: new AbortController() });
  return id;
}

/** For a caller that has finished with its ticket, so it does not crowd out an administrator's open preview. */
export const discardTicket = (id: string) => void tickets.delete(id);

export function requirePreviewTicket(actor: string, id: string) {
  const ticket = tickets.get(id);
  if (!ticket || ticket.actor !== actor || ticket.expires <= Date.now()) throw new Error('INVALID_PREVIEW');
  return ticket;
}

export function cancelTicket(actor: string, id: string) {
  const ticket = tickets.get(id);
  if (!ticket || ticket.actor !== actor || ticket.expires <= Date.now()) throw new Error('INVALID_PREVIEW');
  ticket.cancellation.abort();
}

export function previewMetadata(preview: Preview, products: readonly SupplierProductDetail[], knownTargets?: ReadonlySet<string>) {
  const matched = new Set(preview.entries.filter(entry => entry.status === 'matched').map(entry => entry.reference));
  const targets = knownTargets ? new Set([...knownTargets, ...matched]) : matched;
  return products.filter(product => matched.has(product.manufacturerPartNumber)).map(product => ({
    reference: product.manufacturerPartNumber, groups: metadataEvidence(product, targets),
  }));
}

type Choice = { reference: string; groups: MetadataGroup[]; name?: string; description?: string };
type State = {
  manufacturerName: string | null; manufacturerDescription: string | null; metadataSourceId: string | null;
  specifications: Prisma.JsonValue; policies: Policy[]; catalogueDescription: string;
};
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const asObject = (value: Prisma.JsonValue) => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const include = { textPolicies: { orderBy: { field: 'asc' } }, catalogue: true } satisfies Prisma.ManufacturerProductInclude;
type Product = Prisma.ManufacturerProductGetPayload<{ include: typeof include }>;

function productDigest({ catalogue, textPolicies, ...product }: Product) {
  return createHash('sha256').update(JSON.stringify(product)).digest('hex');
}

function state(product: Product): State {
  const { manufacturerName, manufacturerDescription, metadataSourceId, specifications, textPolicies } = product;
  return { manufacturerName, manufacturerDescription, metadataSourceId, specifications,
    policies: textPolicies, catalogueDescription: product.catalogue!.description };
}

function parseChoices(body: unknown): Choice[] {
  if (!Array.isArray(body) || !body.length || body.length > 20) throw new Error('INVALID_SELECTION');
  const seen = new Set<string>();
  for (const choice of body) {
    if (!choice || typeof choice.reference !== 'string' || seen.has(choice.reference) ||
      !Array.isArray(choice.groups) || choice.groups.some((group: MetadataGroup) => !metadataGroups.includes(group)) ||
      new Set(choice.groups).size !== choice.groups.length ||
      [choice.name, choice.description].some(value => value !== undefined && (typeof value !== 'string' || !/^(keep|use:\d{1,2})$/.test(value))) ||
      (!choice.groups.length && !choice.name && !choice.description)) throw new Error('INVALID_SELECTION');
    seen.add(choice.reference);
  }
  return body;
}

async function writeState(tx: Prisma.TransactionClient, product: Product, next: State) {
  const { policies, catalogueDescription, specifications, ...columns } = next;
  const updated = await tx.manufacturerProduct.updateMany({
    where: { id: product.id, revision: product.revision },
    data: { ...columns, specifications: specifications === null ? Prisma.DbNull : json(specifications), revision: { increment: 1 } },
  });
  if (updated.count !== 1) throw new Error('STALE_PREVIEW');
  await tx.catalogueProductTextPolicy.deleteMany({ where: { productId: product.id } });
  await tx.catalogueProductTextPolicy.createMany({ data: policies.map(policy => ({ ...policy, productId: product.id })) });
  if (catalogueDescription !== product.catalogue!.description) {
    await tx.catalogItem.update({ where: { id: product.catalogueId! }, data: { description: catalogueDescription } });
  }
  return tx.manufacturerProduct.findUniqueOrThrow({ where: { id: product.id }, include });
}

export async function lockCatalogue(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`LOCK TABLE "CatalogItem", "Manufacturer", "ManufacturerAlias", "ManufacturerProduct", "CatalogueProductTextPolicy" IN SHARE ROW EXCLUSIVE MODE`;
}

export async function applySync(db: Pick<PrismaClient, '$transaction' | 'supplierSyncRun' | 'supplier'>, actor: string, ticketId: string, body: unknown, reason: string, signal?: AbortSignal) {
  if (!retentionEnabled()) throw new Error('RETENTION_DISABLED');
  if (!/^[a-f0-9-]{36}$/.test(ticketId) || !reason.trim() || reason.length > 500) throw new Error('INVALID_SELECTION');
  const choices = parseChoices(body);
  const key = 'apply:' + ticketId;
  const requestDigest = createHash('sha256').update(JSON.stringify([reason, choices.map(({ reference, groups, name, description }) => ({
    reference, groups: [...groups].sort(), name, description,
  })).sort((a, b) => a.reference.localeCompare(b.reference))])).digest('hex');
  const ensureReplay = (run: { actorId: string | null; requestDigest: string | null }) => {
    if (run.actorId !== actor) throw new Error('INVALID_PREVIEW');
    if (run.requestDigest !== requestDigest) throw new Error('REPLAY_CONFLICT');
  };
  const prior = await db.supplierSyncRun.findFirst({ where: { idempotencyKey: key, supplier: { key: supplierKey } } });
  if (prior) {
    ensureReplay(prior);
    return prior;
  }
  const ticket = tickets.get(ticketId);
  if (!ticket || ticket.actor !== actor || ticket.expires <= Date.now()) throw new Error('INVALID_PREVIEW');
  const cancellation = signal ? AbortSignal.any([signal, ticket.cancellation.signal]) : ticket.cancellation.signal;
  const { preview, products } = ticket;
  const evidence = new Map(previewMetadata(preview, products, ticket.knownTargets).map(item => [item.reference, item.groups]));
  if (choices.some(choice => !evidence.has(choice.reference))) throw new Error('INVALID_SELECTION');

  try {
    return await db.$transaction(async tx => {
      await lockCatalogue(tx);
      const supplier = await ensureSupplier(tx);
      const duplicate = await tx.supplierSyncRun.findUnique({ where: { supplierId_idempotencyKey: { supplierId: supplier.id, idempotencyKey: key } } });
      if (duplicate) {
        ensureReplay(duplicate);
        return duplicate;
      }
      cancellation.throwIfAborted();
      if (ticket.expires <= Date.now()) throw new Error('INVALID_PREVIEW');
      const current = await readSnapshotInTransaction(tx, preview.references, schneiderManufacturer);
      if (current.manufacturerId !== preview.manufacturerId) throw new Error('STALE_PREVIEW');
      assertFreshPreview(preview, current.snapshot);
      const manufacturer = await ensureManufacturer(tx);
      const run = await tx.supplierSyncRun.create({ data: {
        supplierId: supplier.id, idempotencyKey: key, requestDigest, actorId: actor, approvedById: actor, approvedAt: new Date(),
      } });
      for (const [sequence, entry] of preview.entries.entries()) {
        cancellation.throwIfAborted();
        const choice = choices.find(item => item.reference === entry.reference);
        if (!choice) {
          await tx.supplierSyncChange.create({ data: { runId: run.id, sequence, entityType: 'SKIPPED', entityId: entry.reference } });
          continue;
        }
        const catalogueId = entry.catalogueIds[0];
        const added = selectedMetadata(evidence.get(entry.reference)!, choice.groups);
        if (Object.keys(added).length !== choice.groups.length) throw new Error('INVALID_SELECTION');
        const identity = { manufacturerId: manufacturer.id, partNumber: entry.reference };
        const existing = await tx.manufacturerProduct.findUnique({ where: { manufacturerId_partNumber: identity }, include });
        const product = existing?.catalogueId ? existing : existing
          ? await tx.manufacturerProduct.update({ where: { id: existing.id }, data: { catalogueId }, include })
          : await tx.manufacturerProduct.create({ data: { ...identity, catalogueId }, include });
        const before = state(product);
        const next: State = { ...before, policies: [...before.policies] };
        if (Object.keys(added).length) {
          const specifications = asObject(before.specifications);
          if (before.specifications !== null && specifications !== before.specifications) throw new Error('STALE_PREVIEW');
          next.specifications = json({ ...specifications, schneider: { ...asObject(specifications.schneider ?? null), ...added } }) as Prisma.JsonValue;
          next.metadataSourceId = supplier.id;
        }
        for (const [field, decision] of [['NAME', choice.name], ['DESCRIPTION', choice.description]] as const) {
          if (!decision) continue;
          const comparison = entry.fields[field]!;
          const upstream = comparison.upstreamChoices ?? (comparison.upstream ? [comparison.upstream] : []);
          const override = decision === 'keep';
          const value = override ? comparison.current : upstream[Number(decision.slice(4))];
          if (value == null) throw new Error('INVALID_SELECTION');
          next.policies = next.policies.filter(policy => policy.field !== field);
          next.policies.push({ productId: product.id, field, mode: override ? 'OVERRIDE' : 'MANUFACTURER',
            overrideValue: override ? value : null, actorId: actor, reason });
          if (!override && field === 'NAME') next.manufacturerName = value;
          if (!override && field === 'DESCRIPTION') next.manufacturerDescription = value;
          if (field === 'DESCRIPTION') next.catalogueDescription = value;
        }
        if (existing?.catalogueId && isDeepStrictEqual(before, next)) {
          await tx.supplierSyncChange.create({ data: { runId: run.id, sequence, entityType: 'SKIPPED', entityId: entry.reference } });
          continue;
        }
        const applied = await writeState(tx, product, next);
        await tx.supplierSyncChange.create({ data: {
          runId: run.id, sequence, entityType: 'PRODUCT_METADATA', entityId: product.id,
          before: json({ ...before, catalogueId: existing?.catalogueId ?? null, existed: Boolean(existing), reason }),
          after: json({ ...state(applied), productDigest: productDigest(applied), catalogueUpdatedAt: applied.catalogue!.updatedAt, reference: entry.reference, reason }),
          expectedRevision: product.revision, appliedRevision: applied.revision,
        } });
      }
      cancellation.throwIfAborted();
      return tx.supplierSyncRun.update({ where: { id: run.id }, data: { status: 'APPLIED', appliedAt: new Date() } });
    }, { timeout: 20_000 });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') error = new Error('CANCELLED');
    const code = error instanceof Error ? error.message : '';
    if (code === 'REPLAY_CONFLICT') throw error;
    const failureCode = ['CANCELLED', 'INVALID_PREVIEW', 'STALE_PREVIEW', 'INCOMPLETE_PREVIEW', 'INVALID_SELECTION'].includes(code) ? code : 'SYNC_FAILED';
    const status = failureCode === 'CANCELLED' ? 'CANCELLED' : 'FAILED';
    const supplier = await ensureSupplier(db);
    const recorded = await db.supplierSyncRun.upsert({
      where: { supplierId_idempotencyKey: { supplierId: supplier.id, idempotencyKey: key } }, update: {},
      create: { supplierId: supplier.id, idempotencyKey: key, requestDigest, failureCode, actorId: actor, status,
        changes: { create: choices.map((choice, sequence) => ({ sequence, entityType: status, entityId: choice.reference })) } },
    });
    ensureReplay(recorded);
    if (recorded.status === 'APPLIED') return recorded;
    throw error;
  }
}

export async function rollbackSync(db: Pick<PrismaClient, '$transaction' | 'supplierSyncRun' | 'supplier'>, actor: string, runId: string, signal?: AbortSignal) {
  return db.$transaction(async tx => {
    await lockCatalogue(tx);
    await tx.$executeRaw`LOCK TABLE "ProductAsset", "ProductRelationship", "ProductTechnicalAttribute", "SupplierProduct" IN SHARE ROW EXCLUSIVE MODE`;
    const run = await tx.supplierSyncRun.findFirst({ where: { id: runId, status: 'APPLIED', revertsRunId: null, NOT: { idempotencyKey: { startsWith: 'price:' } }, supplier: { key: supplierKey } }, include: { changes: true, reversals: true } });
    if (!run) throw new Error('INVALID_RUN');
    if (run.reversals.length) return run.reversals[0];
    const reversal = await tx.supplierSyncRun.create({ data: {
      supplierId: run.supplierId, idempotencyKey: 'rollback:' + runId, actorId: actor, revertsRunId: runId,
      status: 'APPLIED', appliedAt: new Date(), jobId: run.jobId,
    } });
    // What was rolled back has to be fetched again, so the run it came from no longer serves as a checkpoint.
    if (run.jobId) await tx.supplierSyncJob.updateMany({ where: { id: run.jobId }, data: { checkpointAt: null } });
    for (const change of run.changes.filter(item => item.entityType === 'PRODUCT_METADATA')) {
      if (signal?.aborted) throw new Error('CANCELLED');
      const product = await tx.manufacturerProduct.findUnique({ where: { id: change.entityId }, include });
      const { productDigest: expectedDigest, catalogueUpdatedAt, reference, reason, ...expected } = change.after as unknown as State & {
        productDigest: string; catalogueUpdatedAt: string; reference: string; reason: string;
      };
      if (!product?.catalogue || product.revision !== change.appliedRevision ||
        product.catalogue.updatedAt.toISOString() !== catalogueUpdatedAt ||
        productDigest(product) !== expectedDigest ||
        !isDeepStrictEqual(json(state(product)), expected)) throw new Error('ROLLBACK_CONFLICT');
      const { catalogueId, existed, reason: originalReason, ...before } = change.before as unknown as State & {
        catalogueId: string | null; existed: boolean; reason: string;
      };
      const restored = await writeState(tx, product, before);
      if (!existed) {
        const where = { productId: product.id };
        const children = await Promise.all([
          tx.productAsset.count({ where }), tx.productRelationship.count({ where }),
          tx.productTechnicalAttribute.count({ where }), tx.supplierProduct.count({ where }),
        ]);
        if (children.some(Boolean)) throw new Error('ROLLBACK_CONFLICT');
        await tx.manufacturerProduct.delete({ where: { id: product.id } });
      }
      else if (catalogueId !== product.catalogueId) await tx.manufacturerProduct.update({ where: { id: product.id }, data: { catalogueId } });
      await tx.supplierSyncChange.create({ data: {
        runId: reversal.id, sequence: change.sequence, entityId: reference, entityType: 'ROLLED_BACK',
        before: json(expected), after: json({ ...state(restored), catalogueId, existed, reason: originalReason }),
        expectedRevision: product.revision, appliedRevision: existed ? restored.revision : null,
      } });
    }
    if (signal?.aborted) throw new Error('CANCELLED');
    return reversal;
  }, { timeout: 20_000 });
}
