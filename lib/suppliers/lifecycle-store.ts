import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { CatalogueInUse, assertCatalogueUnreferenced, lockCatalogueReferences } from '../catalogue-deletion';
import { schneiderManufacturer } from '../catalogue-brands';
import { isAutoManaged, isFormulaPriced } from '../system-definitions';
import { classifyCatalogItem } from '../catalog-service';
import { parseActivation } from './lifecycle-evidence';
import { assertFreshPreview } from './reconciliation';
import { readSnapshotInTransaction } from './reconciliation-store';
import { lockCatalogue, requirePreviewTicket, retentionEnabled } from './sync-store';

const key = schneiderManufacturer.manufacturerKey;
const include = { catalogue: true, textPolicies: { orderBy: { field: 'asc' } } } satisfies Prisma.ManufacturerProductInclude;
type Product = Prisma.ManufacturerProductGetPayload<{ include: typeof include }>;
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function snapshot(product: Product) {
  const { catalogueId, lifecycle, activation, lifecycleReason, lifecycleEffectiveAt, lifecycleRetrievedAt,
    lifecycleEvidence, manufacturerName, manufacturerDescription, sourceLocale, metadataSourceId, textPolicies } = product;
  return { catalogueId, lifecycle, activation, lifecycleReason, lifecycleEffectiveAt, lifecycleRetrievedAt, lifecycleEvidence,
    manufacturerName, manufacturerDescription, sourceLocale, metadataSourceId, textPolicies };
}

type RequestChoice = { reference: string; activation?: ReturnType<typeof parseActivation>; descriptionChoice?: number };
function parseChoices(body: unknown): RequestChoice[] {
  if (!Array.isArray(body) || body.length < 1 || body.length > 20) throw new Error('INVALID_SELECTION');
  const seen = new Set<string>();
  return body.map(choice => {
    if (!choice || typeof choice.reference !== 'string' || seen.has(choice.reference)) throw new Error('INVALID_SELECTION');
    seen.add(choice.reference);
    if (choice.descriptionChoice !== undefined && (!Number.isSafeInteger(choice.descriptionChoice) || choice.descriptionChoice < 0)) {
      throw new Error('INVALID_SELECTION');
    }
    return { reference: choice.reference, activation: choice.activation === undefined ? undefined : parseActivation(choice.activation),
      descriptionChoice: choice.descriptionChoice };
  }).sort((a, b) => a.reference.localeCompare(b.reference));
}

export async function applyLifecycle(db: PrismaClient, actor: string, ticketId: string, body: unknown, reason: string) {
  if (!retentionEnabled()) throw new Error('RETENTION_DISABLED');
  if (!reason.trim() || reason.length > 500) throw new Error('INVALID_SELECTION');
  const choices = parseChoices(body);
  const idempotencyKey = 'lifecycle:' + ticketId;
  const requestDigest = digest([choices, reason]);
  return db.$transaction(async tx => {
    await lockCatalogue(tx);
    if (choices.some(choice => choice.activation)) {
      await tx.$executeRaw`LOCK TABLE "MccbTripBaseRule", "PairingRule" IN SHARE MODE`;
    }
    const prior = await tx.supplierSyncRun.findFirst({ where: { idempotencyKey, supplier: { key } } });
    if (prior) {
      if (prior.actorId !== actor || prior.requestDigest !== requestDigest) throw new Error('REPLAY_CONFLICT');
      return prior;
    }
    const { preview } = requirePreviewTicket(actor, ticketId);
    const current = await readSnapshotInTransaction(tx, preview.references, schneiderManufacturer);
    if (current.manufacturerId !== preview.manufacturerId) throw new Error('STALE_PREVIEW');
    assertFreshPreview(preview, current.snapshot);
    const supplier = await tx.supplier.upsert({ where: { key }, update: {}, create: { key, name: 'Schneider Electric' } });
    const manufacturer = await tx.manufacturer.upsert({ where: { key }, update: {}, create: { key, name: 'Schneider Electric' } });
    const run = await tx.supplierSyncRun.create({ data: {
      supplierId: supplier.id, actorId: actor, idempotencyKey, requestDigest, approvedById: actor,
      approvedAt: new Date(), appliedAt: new Date(), status: 'APPLIED',
    } });
    for (const [sequence, choice] of choices.entries()) {
      const entry = preview.entries.find(item => item.reference === choice.reference);
      if (!entry?.observation || (entry.status !== 'new-candidate' && entry.status !== 'matched')) throw new Error('INVALID_SELECTION');
      const observation = entry.observation;
      const identity = { manufacturerId: manufacturer.id, partNumber: entry.reference };
      const previous = await tx.manufacturerProduct.findUnique({ where: { manufacturerId_partNumber: identity }, include });
      let catalogueId = entry.catalogueIds[0] ?? null;
      const status = observation.status === 'UNVERIFIED' ? previous?.lifecycle ?? 'UNVERIFIED' : observation.status;
      let activation = status === 'DISCONTINUED' && catalogueId ? 'RETIRED' as const : previous?.activation ?? 'INACTIVE';
      const managedName = entry.fields.NAME?.upstream ?? null;
      const descriptions = entry.fields.DESCRIPTION?.upstreamChoices ?? (entry.fields.DESCRIPTION?.upstream ? [entry.fields.DESCRIPTION.upstream] : []);
      const managedDescription = descriptions[choice.descriptionChoice ?? (descriptions.length === 1 ? 0 : -1)] ?? null;
      const config = choice.activation;
      if (config) {
        if (entry.status !== 'new-candidate' || previous?.catalogueId || observation.status !== 'CURRENT' || !managedName) throw new Error('ACTIVATION_UNVERIFIED');
        const description = config.descriptionOverride ?? managedDescription;
        if (!description) throw new Error('INVALID_SELECTION');
        const { category, subcategory, unitPrice, labourHours, meterType } = config;
        const classification = classifyCatalogItem(description, entry.reference, category, subcategory, '', managedName);
        if (classification.isCopperPriced || isAutoManaged(entry.reference.toUpperCase()) || isFormulaPriced(entry.reference.toUpperCase()) || (classification.meterType && !meterType)) throw new Error('CONFIGURATION_REQUIRED');
        const refs = { equals: entry.reference, mode: 'insensitive' as const };
        const [trips, pairings] = await Promise.all([
          tx.mccbTripBaseRule.count({ where: { OR: [{ tripPartNumber: refs }, { basePartNumber: refs }] } }),
          tx.pairingRule.count({ where: { OR: [{ inputPartNumber: refs }, { outputPartNumber: refs }] } }),
        ]);
        if (trips || pairings) throw new Error('CONFIGURATION_REQUIRED');
        const catalogue = await tx.catalogItem.create({ data: {
          partNumber: entry.reference, brand: schneiderManufacturer.verifiedNames[0], description,
          category, subcategory, unitPrice, labourHours, meterType,
        } });
        catalogueId = catalogue.id;
        activation = 'ACTIVE';
      }
      const lifecycleRetrievedAt = new Date(observation.retrievedAt);
      const retainsVerifiedStatus = observation.status === 'UNVERIFIED' && previous && previous.lifecycle !== 'UNVERIFIED';
      const data = {
        catalogueId, lifecycle: status, activation,
        ...(!retainsVerifiedStatus ? { lifecycleEvidence: json(observation), lifecycleRetrievedAt } : {}),
        ...(observation.status !== 'UNVERIFIED' ? {
          lifecycleReason: reason,
          lifecycleEffectiveAt: observation.status === 'DISCONTINUED' && entry.sourceExpirationDate
            ? new Date(entry.sourceExpirationDate) : lifecycleRetrievedAt,
        } : {}),
        ...(config || !catalogueId ? { manufacturerName: managedName, manufacturerDescription: managedDescription } : {}),
        ...(!previous?.metadataSourceId ? { metadataSourceId: supplier.id } : {}),
      };
      const product = previous
        ? await tx.manufacturerProduct.update({ where: { id: previous.id }, data: { ...data, revision: { increment: 1 } } })
        : await tx.manufacturerProduct.create({ data: { ...identity, ...data, revision: 1 } });
      if (config) {
        await tx.catalogueProductTextPolicy.deleteMany({ where: { productId: product.id } });
        await tx.catalogueProductTextPolicy.createMany({ data: [
          { field: 'NAME', overrideValue: config.nameOverride },
          { field: 'DESCRIPTION', overrideValue: config.descriptionOverride },
        ].map(({ field, overrideValue }) => ({ productId: product.id, field: field as 'NAME' | 'DESCRIPTION',
          mode: overrideValue ? 'OVERRIDE' : 'MANUFACTURER', overrideValue, reason, actorId: actor })) });
      }
      const after = await tx.manufacturerProduct.findUniqueOrThrow({ where: { id: product.id }, include });
      await tx.supplierSyncChange.create({ data: {
        runId: run.id, sequence, entityId: product.id, entityType: config ? 'PRODUCT_ACTIVATION' : 'PRODUCT_LIFECYCLE',
        expectedRevision: previous?.revision, appliedRevision: after.revision,
        before: previous ? json(snapshot(previous)) : Prisma.DbNull,
        after: json({ ...snapshot(after), reference: entry.reference, reason, observation, digest: digest(after),
          ...(config ? { approvedConfiguration: config } : {}) }),
      } });
    }
    return run;
  }, { timeout: 20_000 });
}

export async function rollbackLifecycle(db: PrismaClient, actor: string, runId: string) {
  return db.$transaction(async tx => {
    await lockCatalogueReferences(tx);
    await lockCatalogue(tx);
    await tx.$executeRaw`LOCK TABLE "ProductAsset", "ProductRelationship", "ProductTechnicalAttribute", "SupplierProduct" IN SHARE ROW EXCLUSIVE MODE`;
    const run = await tx.supplierSyncRun.findFirst({ where: { id: runId, status: 'APPLIED', supplier: { key },
      idempotencyKey: { startsWith: 'lifecycle:' }, revertsRunId: null }, include: { changes: true, reversals: true } });
    if (!run) throw new Error('INVALID_RUN');
    if (run.reversals.length) return run.reversals[0];
    const reversal = await tx.supplierSyncRun.create({ data: {
      supplierId: run.supplierId, idempotencyKey: 'rollback:' + run.id, revertsRunId: run.id, actorId: actor,
      status: 'APPLIED', appliedAt: new Date(),
    } });
    for (const change of run.changes) {
      const product = await tx.manufacturerProduct.findUnique({ where: { id: change.entityId }, include });
      const applied = change.after as unknown as { digest: string; reference: string };
      if (!product || digest(product) !== applied.digest) throw new Error('ROLLBACK_CONFLICT');
      const activatedCatalogueId = change.entityType === 'PRODUCT_ACTIVATION' ? product.catalogueId : null;
      const before = change.before as unknown as ReturnType<typeof snapshot> | null;
      if (before) {
        const { textPolicies, lifecycleEvidence, ...data } = before;
        await tx.manufacturerProduct.update({ where: { id: product.id }, data: {
          ...data, lifecycleEvidence: lifecycleEvidence === null ? Prisma.DbNull : json(lifecycleEvidence), revision: { increment: 1 },
        } });
        if (activatedCatalogueId) {
          await tx.catalogueProductTextPolicy.deleteMany({ where: { productId: product.id } });
          await tx.catalogueProductTextPolicy.createMany({ data: textPolicies });
        }
      } else {
        const where = { productId: product.id };
        const counts = await Promise.all([tx.productAsset.count({ where }), tx.productRelationship.count({ where }),
          tx.productTechnicalAttribute.count({ where }), tx.supplierProduct.count({ where })]);
        if (counts.some(Boolean)) throw new Error('ROLLBACK_CONFLICT');
        await tx.manufacturerProduct.delete({ where: { id: product.id } });
      }
      if (activatedCatalogueId) {
        const where = { id: activatedCatalogueId };
        try {
          await assertCatalogueUnreferenced(tx, where);
        } catch (error) {
          if (error instanceof CatalogueInUse) throw new Error('ROLLBACK_CONFLICT');
          throw error;
        }
        await tx.catalogItem.delete({ where });
      }
      await tx.supplierSyncChange.create({ data: {
        runId: reversal.id, sequence: change.sequence, entityId: applied.reference, entityType: 'ROLLED_BACK',
        before: json(snapshot(product)), after: before ? json(before) : Prisma.DbNull,
        expectedRevision: product.revision, appliedRevision: before ? product.revision + 1 : null,
      } });
    }
    return reversal;
  }, { timeout: 20_000 });
}

export async function listLifecycle(db: PrismaClient, params: URLSearchParams) {
  const search = params.get('search')?.trim().slice(0, 128);
  const status = params.get('status');
  const data = await db.manufacturerProduct.findMany({
    where: {
      manufacturer: { key },
      ...(status === 'CANDIDATE' ? { catalogueId: null } : {}),
      ...(status === 'CURRENT' || status === 'DISCONTINUED' || status === 'UNVERIFIED' ? { lifecycle: status } : {}),
      ...(search ? { OR: [{ partNumber: { contains: search, mode: 'insensitive' } },
        { manufacturerDescription: { contains: search, mode: 'insensitive' } }] } : {}),
    },
    orderBy: [{ lifecycleRetrievedAt: { sort: 'desc', nulls: 'last' } }, { partNumber: 'asc' }],
    take: 50,
    select: { id: true, partNumber: true, catalogueId: true, manufacturerDescription: true, lifecycle: true,
      activation: true, lifecycleEvidence: true, lifecycleRetrievedAt: true },
  });
  return data;
}
