import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { schneiderManufacturer } from '../catalogue-brands';
import { isFormulaPriced } from '../system-definitions';
import {
  commercialSemantics, compareCost, evaluatePolicy, freshness, priceBlockers, verificationGate,
  type Blockers, type ObservationFacts, type PricePolicy, type ProductFacts,
} from './pricing';
import { catalogueCost, type CostState } from '../catalogue-cost';
import { accountScope, automaticPriceApplyEnabled, priceRetentionEnabled } from './pricing-env';
import { maxPreviewReferences } from './references';
import { SupplierApiError, type SupplierPriceQuote } from './schneider-response';
import { lockCatalogue } from './sync-store';

const supplierKey = 'schneider-electric';
type Env = Readonly<Record<string, string | undefined>>;
type Db = PrismaClient;
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const num = (value: Prisma.Decimal | null | undefined) => (value === null || value === undefined ? null : Number(value));

export class PricingError extends Error {
  constructor(readonly code: string, readonly detail?: unknown) { super(code); this.name = 'PricingError'; }
}

const catalogueFacts = (row: { partNumber: string | null; category: string | null; isCopperPriced: boolean; components: Prisma.JsonValue | null; unitPrice?: number; zeroCostDecision?: { intentional: boolean } | null }): ProductFacts => ({
  intentionalZero: row.unitPrice === 0 && row.zeroCostDecision?.intentional === true,
  partNumber: row.partNumber, category: row.category, isCopperPriced: row.isCopperPriced, hasComponents: row.components !== null,
  formulaPriced: row.partNumber ? isFormulaPriced(row.partNumber) : false,
});

function policyFacts(policy: { mode: PricePolicy['mode']; manualException: boolean; maxPercent: Prisma.Decimal | null; maxAbsolute: Prisma.Decimal | null } | null | undefined): PricePolicy | null {
  return policy ? { mode: policy.mode, manualException: policy.manualException, maxPercent: num(policy.maxPercent), maxAbsolute: num(policy.maxAbsolute) } : null;
}

function assess(row: Parameters<typeof catalogueFacts>[0] & { unitPrice: number }, facts: ObservationFacts, policy: PricePolicy | null, now: Date, env: Env) {
  const comparison = compareCost(row.unitPrice, facts);
  const blockers = priceBlockers(catalogueFacts(row), facts, now);
  const { action } = evaluatePolicy({ policy, comparison, blockers, environment: { automaticEnabled: automaticPriceApplyEnabled(env) } });
  return { comparison, blockers, action, freshness: freshness(facts, now) };
}

export interface CheckResult {
  reference: string; status: 'checked' | 'unmatched' | 'failed' | 'unstarted'; code?: string; catalogueId?: string;
  stored: boolean; observationId?: string; netAmount?: number; currency?: string;
  comparison?: ReturnType<typeof compareCost>; blockers?: Blockers; action?: string; freshness?: ReturnType<typeof freshness>;
}

const matchCatalogue = async (db: Pick<PrismaClient, 'catalogItem'>, reference: string) => {
  const rows = await db.catalogItem.findMany({ where: { partNumber: reference, brand: { in: [...schneiderManufacturer.verifiedNames] } }, include: { zeroCostDecision: true } });
  return rows.length === 1 ? rows[0] : null;
};

async function persistObservation(db: Db, actor: string, row: { id: string; partNumber: string | null }, quote: SupplierPriceQuote, facts: ObservationFacts, scopeKey: string) {
  return db.$transaction(async tx => {
    const supplier = await tx.supplier.upsert({ where: { key: supplierKey }, create: { key: supplierKey, name: 'Schneider Electric' }, update: {} });
    const manufacturer = await tx.manufacturer.upsert({ where: { key: schneiderManufacturer.manufacturerKey }, create: { key: schneiderManufacturer.manufacturerKey, name: 'Schneider Electric' }, update: {} });
    const identity = { manufacturerId: manufacturer.id, partNumber: row.partNumber! };
    const existing = await tx.manufacturerProduct.findUnique({ where: { manufacturerId_partNumber: identity } });
    if (existing && existing.catalogueId !== row.id) throw new PricingError('IDENTITY_CONFLICT');
    const product = existing ?? await tx.manufacturerProduct.create({ data: { ...identity, catalogueId: row.id } });
    const supplierProduct = await tx.supplierProduct.upsert({
      where: { supplierId_externalReference: { supplierId: supplier.id, externalReference: row.partNumber! } },
      create: { supplierId: supplier.id, productId: product.id, externalReference: row.partNumber! }, update: {},
    });
    if (supplierProduct.productId !== product.id) throw new PricingError('IDENTITY_CONFLICT');
    const account = await tx.supplierAccount.upsert({ where: { supplierId_scopeKey: { supplierId: supplier.id, scopeKey } }, create: { supplierId: supplier.id, scopeKey }, update: {} });
    const observation = await tx.supplierPriceObservation.create({ data: {
      supplierId: supplier.id, supplierProductId: supplierProduct.id, accountId: account.id, currency: quote.currency,
      requestedQuantity: quote.requestedQuantity, netAmount: quote.netAmount, totalNetAmount: quote.totalNetAmount, listAmount: quote.listAmount,
      unitOfMeasure: facts.unitOfMeasure, sourceNetPriceUom: quote.sourceNetPriceUom, priceBasisQuantity: facts.priceBasisQuantity,
      taxTreatment: facts.taxTreatment, minimumOrderQuantity: quote.minimumOrderQuantity, standardLeadTime: quote.standardLeadTime,
      requestedPriceDate: quote.requestedPriceDate ? new Date(quote.requestedPriceDate) : null, sourcePriceDate: quote.sourcePriceDate,
      retrievedAt: quote.retrievedAt, checkedById: actor,
    } });
    return observation.id;
  });
}

/** Live read-only NetPrice requests, one at a time. Observations persist only when price retention is approved. */
export async function checkPrices(
  db: Db, client: { getNetPrice(reference: string, quantity: number, options?: { signal?: AbortSignal }): Promise<SupplierPriceQuote> },
  { actor, references, quantity = 1, signal, now = new Date(), env = process.env }:
    { actor: string; references: readonly string[]; quantity?: number; signal?: AbortSignal; now?: Date; env?: Env },
): Promise<CheckResult[]> {
  const unique = [...new Set(references)];
  if (!unique.length || unique.length > maxPreviewReferences || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 9999
    || unique.some(reference => !reference || reference.length > 128)) throw new PricingError('INVALID_SELECTION');
  const semantics = commercialSemantics(env);
  const scope = accountScope(env);
  const results: CheckResult[] = [];
  let stop: string | null = null;
  for (const reference of unique) {
    if (stop || signal?.aborted) { results.push({ reference, status: 'unstarted', code: stop ?? 'CANCELLED', stored: false }); continue; }
    const row = await matchCatalogue(db, reference);
    if (!row) { results.push({ reference, status: 'unmatched', stored: false }); continue; }
    let quote: SupplierPriceQuote;
    try {
      quote = await client.getNetPrice(reference, quantity, { signal });
    } catch (error) {
      const code = error instanceof SupplierApiError ? error.code : 'CHECK_FAILED';
      const status = error instanceof SupplierApiError ? error.status : undefined;
      if (code === 'BUYER_UNAUTHORIZED' || code === 'CANCELLED' || status === 401 || status === 403 || status === 429) stop = code;
      results.push({ reference, status: 'failed', code, catalogueId: row.id, stored: false });
      continue;
    }
    const facts: ObservationFacts = { ...quote, ...semantics, accountKnown: scope.known };
    const policy = policyFacts(await db.supplierPricePolicy.findFirst({ where: { product: { catalogueId: row.id } } }));
    const view = assess(row, facts, policy, now, env);
    let observationId: string | undefined;
    if (priceRetentionEnabled(env)) {
      try { observationId = await persistObservation(db, actor, row, quote, facts, scope.key); } catch (error) {
        results.push({ reference, status: 'failed', code: error instanceof PricingError ? error.code : 'STORE_FAILED', catalogueId: row.id, stored: false });
        continue;
      }
    }
    results.push({ reference, status: 'checked', catalogueId: row.id, stored: Boolean(observationId), observationId,
      netAmount: quote.netAmount, currency: quote.currency, ...view });
  }
  return results;
}

const observationInclude = { supplierProduct: { include: { product: { include: { catalogue: { include: { zeroCostDecision: true } }, pricePolicy: true } } } }, account: true } satisfies Prisma.SupplierPriceObservationInclude;
type StoredObservation = Prisma.SupplierPriceObservationGetPayload<{ include: typeof observationInclude }>;

const observationFacts = (o: StoredObservation): ObservationFacts => ({
  currency: o.currency, requestedQuantity: Number(o.requestedQuantity), netAmount: num(o.netAmount), listAmount: num(o.listAmount),
  unitOfMeasure: o.unitOfMeasure, priceBasisQuantity: num(o.priceBasisQuantity), taxTreatment: o.taxTreatment,
  accountKnown: o.account.scopeKey.startsWith('sap:'), retrievedAt: o.retrievedAt, sourcePriceDate: o.sourcePriceDate,
});

export interface ApprovalRequest { observationId: string; expectedCost: number; expectedUpdatedAt: string; acknowledge: string[]; verification?: { reference: string } }

export async function approvePrices(
  db: Db, actor: string, key: string, requests: readonly ApprovalRequest[], reason: string,
  { now = new Date(), env = process.env, automatic = false }: { now?: Date; env?: Env; automatic?: boolean } = {},
) {
  if (!priceRetentionEnabled(env)) throw new PricingError('RETENTION_DISABLED');
  if (!requests.length || requests.length > 100 || !reason.trim() || reason.length > 500 || !key || key.length > 80
    || new Set(requests.map(request => request.observationId)).size !== requests.length
    || requests.some(request => !Number.isFinite(request.expectedCost) || !Array.isArray(request.acknowledge))) throw new PricingError('INVALID_SELECTION');
  const sorted = [...requests].sort((a, b) => a.observationId.localeCompare(b.observationId));
  const idempotencyKey = 'price:' + key;
  const requestDigest = digest([reason, automatic, sorted.map(r => ({ ...r, acknowledge: [...r.acknowledge].sort() }))]);
  const replay = (run: { actorId: string | null; requestDigest: string | null }) => {
    if (run.actorId !== actor || run.requestDigest !== requestDigest) throw new PricingError('REPLAY_CONFLICT');
  };
  return db.$transaction(async tx => {
    await lockCatalogue(tx);
    await tx.$executeRaw`LOCK TABLE "SupplierPriceObservation", "SupplierPricePolicy", "CatalogueCostApproval" IN SHARE ROW EXCLUSIVE MODE`;
    const supplier = await tx.supplier.upsert({ where: { key: supplierKey }, create: { key: supplierKey, name: 'Schneider Electric' }, update: {} });
    const prior = await tx.supplierSyncRun.findUnique({ where: { supplierId_idempotencyKey: { supplierId: supplier.id, idempotencyKey } } });
    if (prior) { replay(prior); return prior; }
    const run = await tx.supplierSyncRun.create({ data: {
      supplierId: supplier.id, idempotencyKey, requestDigest, actorId: actor, approvedById: actor, approvedAt: now,
    } });
    for (const [sequence, request] of sorted.entries()) {
      const observation = await tx.supplierPriceObservation.findUnique({ where: { id: request.observationId }, include: observationInclude });
      const catalogue = observation?.supplierProduct.product.catalogue;
      if (!observation || !catalogue) throw new PricingError('INVALID_SELECTION', request.observationId);
      const newer = await tx.supplierPriceObservation.count({ where: {
        supplierProductId: observation.supplierProductId, accountId: observation.accountId, currency: observation.currency,
        requestedQuantity: observation.requestedQuantity, retrievedAt: { gt: observation.retrievedAt },
      } });
      if (newer) throw new PricingError('SUPERSEDED', catalogue.partNumber);
      if (catalogue.unitPrice !== request.expectedCost || catalogue.updatedAt.toISOString() !== request.expectedUpdatedAt) throw new PricingError('STALE_PRICE', catalogue.partNumber);
      const policy = policyFacts(observation.supplierProduct.product.pricePolicy);
      const view = assess(catalogue, observationFacts(observation), policy, now, env);
      if (view.blockers.hard.length) throw new PricingError('BLOCKED', { reference: catalogue.partNumber, blockers: view.blockers.hard });
      if (automatic && view.action !== 'AUTO_APPLY') throw new PricingError('POLICY_NOT_AUTOMATIC', catalogue.partNumber);
      const gate = verificationGate(view.blockers.unverified, request);
      if (!gate.ok) {
        if (gate.missing === 'REFERENCE') throw new PricingError('VERIFICATION_REQUIRED', { reference: catalogue.partNumber, unverified: view.blockers.unverified });
        throw new PricingError('ACKNOWLEDGEMENT_REQUIRED', { reference: catalogue.partNumber, missing: view.blockers.unverified.filter(item => !request.acknowledge.includes(item)) });
      }
      const approvedCost = Number(observation.netAmount);
      const changed = await tx.catalogItem.updateMany({ where: { id: catalogue.id, unitPrice: catalogue.unitPrice, updatedAt: catalogue.updatedAt }, data: { unitPrice: approvedCost } });
      if (changed.count !== 1) throw new PricingError('STALE_PRICE', catalogue.partNumber);
      const updated = await tx.catalogItem.findUniqueOrThrow({ where: { id: catalogue.id } });
      await tx.catalogueCostApproval.create({ data: {
        catalogueId: catalogue.id, observationId: observation.id, runId: run.id, previousCost: catalogue.unitPrice, approvedCost,
        currency: observation.currency, acknowledged: view.blockers.unverified, reason: gate.reference ? `${reason}\nCommercial verification: ${gate.reference}` : reason, approvedById: actor, effectiveFrom: now,
      } });
      await tx.supplierSyncChange.create({ data: {
        runId: run.id, sequence, entityType: 'CATALOGUE_COST', entityId: catalogue.id,
        before: json({ unitPrice: catalogue.unitPrice, reference: catalogue.partNumber }),
        after: json({ unitPrice: updated.unitPrice, catalogueUpdatedAt: updated.updatedAt, reference: catalogue.partNumber, observationId: observation.id, reason, verification: gate.reference }),
      } });
    }
    return tx.supplierSyncRun.update({ where: { id: run.id }, data: { status: 'APPLIED', appliedAt: now } });
  }, { timeout: 20_000 });
}

export async function rollbackPrices(db: Db, actor: string, runId: string) {
  return db.$transaction(async tx => {
    await lockCatalogue(tx);
    const run = await tx.supplierSyncRun.findFirst({
      where: { id: runId, status: 'APPLIED', revertsRunId: null, idempotencyKey: { startsWith: 'price:' }, supplier: { key: supplierKey } },
      include: { changes: true, reversals: true },
    });
    if (!run) throw new PricingError('INVALID_RUN');
    if (run.reversals.length) return run.reversals[0];
    const reversal = await tx.supplierSyncRun.create({ data: {
      supplierId: run.supplierId, idempotencyKey: 'price-rollback:' + runId, actorId: actor, revertsRunId: runId, status: 'APPLIED', appliedAt: new Date(),
    } });
    for (const change of run.changes.filter(item => item.entityType === 'CATALOGUE_COST')) {
      const before = change.before as { unitPrice: number; reference: string };
      const after = change.after as { unitPrice: number; catalogueUpdatedAt: string; reference: string };
      const restored = await tx.catalogItem.updateMany({
        where: { id: change.entityId, unitPrice: after.unitPrice, updatedAt: new Date(after.catalogueUpdatedAt) }, data: { unitPrice: before.unitPrice },
      });
      if (restored.count !== 1) throw new PricingError('ROLLBACK_CONFLICT', before.reference);
      await tx.catalogueCostApproval.updateMany({ where: { runId, catalogueId: change.entityId }, data: { revertedAt: new Date() } });
      await tx.supplierSyncChange.create({ data: { runId: reversal.id, sequence: change.sequence, entityType: 'ROLLED_BACK', entityId: change.entityId,
        before: json(after), after: json(before) } });
    }
    return reversal;
  }, { timeout: 20_000 });
}

export interface PolicyInput { mode: PricePolicy['mode']; maxPercent: number | null; maxAbsolute: number | null; manualException: boolean; expectedRevision: number | null }

export async function setPricePolicy(db: Db, actor: string, catalogueId: string, input: PolicyInput, reason: string) {
  const valid = (value: number | null) => value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1e9);
  if (!['MANUAL', 'APPROVAL_REQUIRED', 'AUTOMATIC'].includes(input.mode) || !valid(input.maxPercent) || !valid(input.maxAbsolute)
    || (input.mode === 'AUTOMATIC' && (input.maxPercent === null || input.maxAbsolute === null)) || !reason.trim() || reason.length > 500) throw new PricingError('INVALID_POLICY');
  return db.$transaction(async tx => {
    const catalogue = await tx.catalogItem.findUnique({ where: { id: catalogueId } });
    if (!catalogue?.partNumber) throw new PricingError('INVALID_SELECTION');
    const manufacturer = await tx.manufacturer.upsert({ where: { key: schneiderManufacturer.manufacturerKey }, create: { key: schneiderManufacturer.manufacturerKey, name: 'Schneider Electric' }, update: {} });
    const identity = { manufacturerId: manufacturer.id, partNumber: catalogue.partNumber };
    const existing = await tx.manufacturerProduct.findUnique({ where: { manufacturerId_partNumber: identity }, include: { pricePolicy: true } });
    if (existing && existing.catalogueId !== catalogue.id) throw new PricingError('IDENTITY_CONFLICT');
    const product = existing ?? await tx.manufacturerProduct.create({ data: { ...identity, catalogueId: catalogue.id }, include: { pricePolicy: true } });
    const data = { mode: input.mode, manualException: input.manualException, maxPercent: input.maxPercent, maxAbsolute: input.maxAbsolute, actorId: actor, reason };
    if (!product.pricePolicy) {
      if (input.expectedRevision !== null) throw new PricingError('STALE_POLICY');
      return tx.supplierPricePolicy.create({ data: { productId: product.id, ...data } });
    }
    const updated = await tx.supplierPricePolicy.updateMany({ where: { productId: product.id, revision: input.expectedRevision ?? -1 }, data: { ...data, revision: { increment: 1 } } });
    if (updated.count !== 1) throw new PricingError('STALE_POLICY');
    return tx.supplierPricePolicy.findUniqueOrThrow({ where: { productId: product.id } });
  });
}

/** Applies fresh, fully verified, in-threshold changes for AUTOMATIC policies. Disabled unless explicitly approved on the server. */
export async function autoApplyPrices(db: Db, { now = new Date(), env = process.env }: { now?: Date; env?: Env } = {}) {
  if (!automaticPriceApplyEnabled(env) || !priceRetentionEnabled(env)) return { applied: 0, disabled: true };
  const policies = await db.supplierPricePolicy.findMany({ where: { mode: 'AUTOMATIC', manualException: false }, select: { productId: true } });
  let applied = 0;
  for (const { productId } of policies) {
    const latest = await db.supplierPriceObservation.findFirst({
      where: { supplierProduct: { productId }, requestedQuantity: 1 }, orderBy: { retrievedAt: 'desc' }, include: observationInclude,
    });
    const catalogue = latest?.supplierProduct.product.catalogue;
    if (!latest || !catalogue) continue;
    const view = assess(catalogue, observationFacts(latest), policyFacts(latest.supplierProduct.product.pricePolicy), now, env);
    if (view.action !== 'AUTO_APPLY') continue;
    try {
      await approvePrices(db, 'system:automatic', 'auto-' + latest.id, [{ observationId: latest.id, expectedCost: catalogue.unitPrice,
        expectedUpdatedAt: catalogue.updatedAt.toISOString(), acknowledge: [] }], 'Automatic update within approved thresholds', { now, env, automatic: true });
      applied++;
    } catch (error) {
      if (!(error instanceof PricingError)) throw error;
    }
  }
  return { applied, disabled: false };
}

export interface PricingRow {
  catalogueId: string; reference: string; description: string; approvedCost: number | null; costState: CostState; policy: PricePolicy & { revision: number } | null;
  approvedAt: string | null; latest: null | { id: string; netAmount: number | null; currency: string; quantity: number; unitOfMeasure: string | null;
    taxTreatment: string; accountKnown: boolean; retrievedAt: string; sourcePriceDate: string | null; source: string; updatedAt: string };
  comparison: ReturnType<typeof compareCost> | null; blockers: Blockers | null; action: string | null; freshness: ReturnType<typeof freshness>;
  catalogueUpdatedAt: string;
}

export async function listPricing(db: Db, { search = '', filter = 'all', take = 50, now = new Date(), env = process.env }:
  { search?: string; filter?: string; take?: number; now?: Date; env?: Env } = {}) {
  const term = search.trim().slice(0, 128);
  const products = await db.supplierProduct.findMany({
    where: { prices: { some: {} }, product: { catalogueId: { not: null } }, ...(term ? { externalReference: { contains: term, mode: 'insensitive' } } : {}) },
    take: Math.min(Math.max(take, 1), 100), orderBy: { externalReference: 'asc' },
    include: { product: { include: { catalogue: { include: { zeroCostDecision: true } }, pricePolicy: true } } },
  });
  const rows: PricingRow[] = [];
  for (const supplierProduct of products) {
    const catalogue = supplierProduct.product.catalogue!;
    const latest = await db.supplierPriceObservation.findFirst({
      where: { supplierProductId: supplierProduct.id, requestedQuantity: 1 }, orderBy: { retrievedAt: 'desc' }, include: { account: true },
    });
    const approval = await db.catalogueCostApproval.findFirst({ where: { catalogueId: catalogue.id, revertedAt: null }, orderBy: { effectiveFrom: 'desc' } });
    const policy = policyFacts(supplierProduct.product.pricePolicy);
    const cost = catalogueCost({ unitPrice: catalogue.unitPrice, hasComponents: catalogue.components !== null,
      declaredZero: catalogue.unitPrice === 0 && catalogue.zeroCostDecision?.intentional === true,
      approvedZero: catalogue.unitPrice === 0 && (await db.catalogueCostApproval.count({ where: { catalogueId: catalogue.id, revertedAt: null, approvedCost: 0 } })) > 0 });
    let view: ReturnType<typeof assess> | null = null;
    if (latest) {
      const facts: ObservationFacts = { currency: latest.currency, requestedQuantity: 1, netAmount: num(latest.netAmount), listAmount: num(latest.listAmount),
        unitOfMeasure: latest.unitOfMeasure, priceBasisQuantity: num(latest.priceBasisQuantity), taxTreatment: latest.taxTreatment,
        accountKnown: latest.account.scopeKey.startsWith('sap:'), retrievedAt: latest.retrievedAt, sourcePriceDate: latest.sourcePriceDate };
      view = assess(catalogue, facts, policy, now, env);
    }
    const row: PricingRow = {
      catalogueId: catalogue.id, reference: supplierProduct.externalReference, description: catalogue.description,
      approvedCost: cost.amount, costState: cost.state,
      policy: policy ? { ...policy, revision: supplierProduct.product.pricePolicy!.revision } : null,
      approvedAt: approval?.effectiveFrom.toISOString() ?? null,
      latest: latest && { id: latest.id, netAmount: num(latest.netAmount), currency: latest.currency, quantity: 1, unitOfMeasure: latest.unitOfMeasure,
        taxTreatment: latest.taxTreatment, accountKnown: latest.account.scopeKey.startsWith('sap:'), retrievedAt: latest.retrievedAt.toISOString(),
        sourcePriceDate: latest.sourcePriceDate?.toISOString() ?? null, source: latest.source, updatedAt: latest.retrievedAt.toISOString() },
      comparison: view?.comparison ?? null, blockers: view?.blockers ?? null, action: view?.action ?? null,
      freshness: view?.freshness ?? freshness({ retrievedAt: null, sourcePriceDate: null }, now), catalogueUpdatedAt: catalogue.updatedAt.toISOString(),
    };
    const keep = filter === 'changed' ? row.comparison?.direction === 'up' || row.comparison?.direction === 'down'
      : filter === 'approval' ? row.action === 'NEEDS_APPROVAL' : filter === 'stale' ? row.freshness.level === 'stale' || row.freshness.level === 'unknown'
        : filter === 'blocked' ? row.action === 'BLOCKED' : true;
    if (keep) rows.push(row);
  }
  return { rows, generatedAt: now.toISOString() };
}

export async function priceHistory(db: Pick<PrismaClient, 'supplierPriceObservation'>, catalogueId: string) {
  const rows = await db.supplierPriceObservation.findMany({
    where: { supplierProduct: { product: { catalogueId } } }, orderBy: { retrievedAt: 'desc' }, take: 50, include: { account: true },
  });
  return rows.map(o => ({ id: o.id, netAmount: num(o.netAmount), currency: o.currency, quantity: Number(o.requestedQuantity), unitOfMeasure: o.unitOfMeasure,
    taxTreatment: o.taxTreatment, accountKnown: o.account.scopeKey.startsWith('sap:'), source: o.source, retrievedAt: o.retrievedAt.toISOString(),
    sourcePriceDate: o.sourcePriceDate?.toISOString() ?? null }));
}

export const newKey = () => randomUUID();
