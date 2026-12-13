import { createHash } from 'node:crypto';
import { matchCatalogueItem } from './catalogue-identity';
import { lifecycleObservation, type LifecycleObservation } from './lifecycle-evidence';
import { SupplierApiError, validDate } from './schneider-response';
import type { SupplierProductDetail } from './schneider-response';

type Field = 'NAME' | 'DESCRIPTION';
type Lifecycle = 'UNVERIFIED' | 'CURRENT' | 'DISCONTINUED';
type EntryStatus = 'matched' | 'new-candidate' | 'duplicate' | 'ambiguous' | 'composite'
  | 'unverified-manufacturer' | 'unreturned' | 'unavailable' | 'not-attempted';
type Approval = 'identity-review' | 'adopt-field' | 'legacy-review' | 'text-update' | 'activation' | 'retirement' | 'replacement-review';
type StopReason = 'cancelled' | 'rate-limited' | 'access-denied' | 'allowance-spent';
type Failure = 'request-failed' | 'duplicate-response' | StopReason;
type Policy = { field: Field; mode: 'MANUFACTURER' | 'OVERRIDE'; overrideValue: string | null };

export interface PreviewSnapshot {
  aliases: { alias: string; manufacturerId: string }[];
  rows: {
    id: string; partNumber: string | null; brand: string | null; description: string;
    updatedAt: string; components: unknown; stateDigest?: string;
  }[];
  links: {
    manufacturerId: string; partNumber: string; catalogueId: string | null; revision: number;
    lifecycle: Lifecycle; policies: Policy[]; stateDigest?: string; manufacturerName?: string | null; sourceMetadata?: unknown;
  }[];
  coveragePopulation: number;
}

interface FieldPreview {
  legacy: string | null;
  current: string | null;
  upstream: string | null;
  proposed: string | null;
  upstreamChoices?: string[];
  action: 'new-field' | 'supplier-managed-candidate' | 'review' | 'protected-override' | 'propose-update' | 'unchanged' | 'no-evidence';
}

interface Entry {
  reference: string;
  status: EntryStatus;
  catalogueIds: string[];
  fields: Partial<Record<Field, FieldPreview>>;
  lifecycle: Lifecycle;
  currentLifecycle: Lifecycle | null;
  sourceExpirationDate?: string;
  observation?: LifecycleObservation;
  sourceMetadata?: unknown;
  replacements: SupplierProductDetail['relationships'];
  protectedFields: readonly string[];
  approvals: Approval[];
  conflict?: 'duplicate-supplier-response' | 'catalogue-identity' | 'existing-link' | 'composite' | 'manufacturer-identity';
  failure?: Failure;
}

interface PreviewOptions {
  manufacturerId: string;
  batchSize?: number;
  signal?: AbortSignal;
  onEvidence?: (products: readonly SupplierProductDetail[]) => void;
  onProgress?: (attempted: number, planned: number) => void;
}

const protectedFields = ['id', 'partNumber', 'unitPrice', 'labourHours', 'components', 'automationRules',
  'category', 'subcategory', 'notes', 'imageUrl', 'activation'] as const;
const maxReferences = 20;
const maxBatchSize = 10;
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

function order<T>(values: readonly T[], key: (value: T) => string): T[] {
  return [...values].sort((a, b) => compare(key(a), key(b)));
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => compare(a, b)).map(([key, item]) => [key, sortJson(item)]));
  }
  return value;
}

function fingerprint(references: readonly string[], manufacturerId: string, snapshot: PreviewSnapshot): string {
  const refs = new Set(references);
  const rows = order(snapshot.rows.filter(row => row.partNumber !== null && refs.has(row.partNumber)), row => row.id);
  const ids = new Set(rows.map(row => row.id));
  const links = snapshot.links.filter(link => refs.has(link.partNumber) || (link.catalogueId !== null && ids.has(link.catalogueId)));
  const data = {
    references, manufacturerId, rows, aliases: order(snapshot.aliases, alias => alias.alias),
    links: order(links.map(link => ({ ...link, policies: order(link.policies, policy => policy.field) })),
      link => JSON.stringify([link.manufacturerId, link.partNumber])),
  };
  return createHash('sha256').update(JSON.stringify(sortJson(data))).digest('hex');
}

function fieldPreview(legacy: string | null, upstream: string | null, policy?: Policy): FieldPreview {
  const current = policy?.mode === 'OVERRIDE' ? policy.overrideValue ?? legacy : legacy;
  let action: FieldPreview['action'];
  if (policy?.mode === 'OVERRIDE') action = 'protected-override';
  else if (!upstream?.trim()) action = 'no-evidence';
  else if (policy?.mode === 'MANUFACTURER') action = current === upstream ? 'unchanged' : 'propose-update';
  else action = current === upstream ? 'supplier-managed-candidate' : 'review';
  return { legacy, current, upstream, proposed: action === 'propose-update' ? upstream : null, action };
}

function descriptionChoices(product: SupplierProductDetail, legacy: string | null): string[] {
  const groups = [['en-au', 'eng-au'], ['eng', 'en', 'en-gb', 'en-us'], ['']];
  for (const locales of groups) {
    const candidates = product.descriptions.filter(item => locales.includes(item.locale?.toLowerCase() ?? ''));
    const short = [...new Set(candidates.flatMap(item => item.short?.trim() ? [item.short] : []))];
    const long = [...new Set(candidates.flatMap(item => item.long?.trim() ? [item.long] : []))];
    if (legacy !== null && (short.includes(legacy) || long.includes(legacy))) return [legacy];
    const preferred = short.length ? short : long;
    if (preferred.length) return preferred.sort(compare);
  }
  return [];
}

function isComposite(value: unknown): boolean {
  if (value == null || value === '') return false;
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return typeof parsed === 'string' ? true : isComposite(parsed);
    } catch {
      return true;
    }
  }
  if (Array.isArray(value)) return value.length > 0;
  return typeof value !== 'object' || Object.keys(value).length > 0;
}

function scope(references: readonly string[]): string[] {
  if (!references.length || references.length > maxReferences
      || references.some(ref => !ref.trim() || ref.length > 128 || /[\x00-\x1f\x7f]/u.test(ref))) {
    throw new Error('INVALID_PREVIEW_SCOPE');
  }
  return [...new Set(references)].sort(compare);
}

interface RunStats {
  planned: number;
  attempted: number;
  failures: Map<string, Failure>;
  pending: Set<string>;
  stopReason: StopReason | null;
}

export function makePreview(
  input: readonly string[],
  products: readonly SupplierProductDetail[],
  snapshot: PreviewSnapshot,
  options: PreviewOptions,
  stats: RunStats = { planned: 0, attempted: 0, failures: new Map(), pending: new Set(), stopReason: null },
) {
  const references = scope(input);
  const retrievedAt = new Date();
  const aliases = new Map(snapshot.aliases.map(alias => [alias.alias, alias.manufacturerId]));
  const entries = references.map((reference): Entry => {
    const entry: Entry = {
      reference, status: 'unreturned', catalogueIds: [], fields: {}, lifecycle: 'UNVERIFIED',
      currentLifecycle: null, replacements: [], protectedFields, approvals: [],
    };
    const failure = stats.failures.get(reference);
    if (failure) return { ...entry, status: 'unavailable', failure };
    if (stats.pending.has(reference)) return { ...entry, status: 'not-attempted' };
    const returned = products.filter(product => product.manufacturerPartNumber === reference);
    if (!returned.length) return entry;
    if (returned.length !== 1) return { ...entry, status: 'duplicate', conflict: 'duplicate-supplier-response', approvals: ['identity-review'] };
    const [product] = returned;
    if (aliases.get(product.manufacturer) !== options.manufacturerId) {
      return { ...entry, status: 'unverified-manufacturer', conflict: 'manufacturer-identity', approvals: ['identity-review'] };
    }
    const identity = { manufacturerId: options.manufacturerId, partNumber: reference };
    const match = matchCatalogueItem(identity, snapshot.rows, aliases);
    const link = snapshot.links.find(item => item.manufacturerId === identity.manufacturerId && item.partNumber === reference);
    if (match.status === 'review' || match.status === 'ambiguous') {
      return { ...entry, status: 'ambiguous', catalogueIds: match.catalogueIds, conflict: 'catalogue-identity', approvals: ['identity-review'] };
    }
    const matched = match.status === 'matched' ? snapshot.rows.find(item => item.id === match.catalogueId) : undefined;
    if (matched) entry.catalogueIds = [matched.id];
    const otherLink = matched && snapshot.links.some(item => item !== link && item.catalogueId === matched.id);
    if ((link?.catalogueId && link.catalogueId !== matched?.id) || otherLink) {
      return { ...entry, status: 'ambiguous', conflict: 'existing-link', approvals: ['identity-review'] };
    }
    if (matched && isComposite(matched.components)) {
      return { ...entry, status: 'composite', conflict: 'composite', approvals: ['identity-review'] };
    }
    entry.status = matched ? 'matched' : 'new-candidate';
    entry.currentLifecycle = link?.lifecycle ?? null;
    if (matched && link?.sourceMetadata) entry.sourceMetadata = link.sourceMetadata;
    entry.observation = lifecycleObservation(product.sourceStatus, product.relationships, reference, retrievedAt)!;
    entry.lifecycle = entry.observation.status;
    if (entry.lifecycle === 'DISCONTINUED') {
      const expiration = product.sourceStatus.expirationDate;
      if (expiration && validDate(expiration)) entry.sourceExpirationDate = expiration;
      if (matched && entry.currentLifecycle !== 'DISCONTINUED') entry.approvals.push('retirement');
    }
    entry.replacements = order(entry.observation.replacements,
      rel => JSON.stringify(sortJson(rel)));
    if (entry.replacements.length) entry.approvals.push('replacement-review');
    if (!matched && entry.lifecycle !== 'DISCONTINUED') entry.approvals.push('activation');
    const proposals = new Set<Approval>();
    for (const field of ['NAME', 'DESCRIPTION'] as const) {
      const legacy = (field === 'NAME' ? matched?.brand : matched?.description) ?? null;
      const choices = field === 'NAME' ? [product.manufacturer] : descriptionChoices(product, legacy);
      const upstream = choices.length === 1 ? choices[0] : null;
      const policy = link?.policies.find(item => item.field === field);
      const value = fieldPreview(field === 'NAME' && policy?.mode === 'MANUFACTURER' ? link?.manufacturerName ?? legacy : legacy, upstream, policy);
      if (choices.length > 1) {
        value.upstreamChoices = choices;
        if (value.action !== 'protected-override') value.action = 'review';
      } else if (!matched && upstream !== null && value.action !== 'protected-override' && entry.lifecycle !== 'DISCONTINUED') {
        value.action = 'new-field';
        value.proposed = upstream;
      }
      entry.fields[field] = value;
      const action = entry.fields[field]?.action;
      if (action === 'review') proposals.add('legacy-review');
      if (action === 'supplier-managed-candidate') proposals.add('adopt-field');
      if (action === 'propose-update') proposals.add('text-update');
    }
    entry.approvals.push(...proposals);
    return entry;
  });
  const returned = new Set(products.map(product => product.manufacturerPartNumber).filter(ref => references.includes(ref))).size;
  const matched = entries.filter(entry => entry.status === 'matched').length;
  const measured = products.filter(product => references.includes(product.manufacturerPartNumber));
  const sampleBytes = measured.reduce((bytes, product) => bytes + Buffer.byteLength(JSON.stringify(product)), 0);
  const counts: Record<EntryStatus, number> = {
    matched: 0, 'new-candidate': 0, duplicate: 0, ambiguous: 0, composite: 0, 'unverified-manufacturer': 0,
    unreturned: 0, unavailable: 0, 'not-attempted': 0,
  };
  const estimatedChanges = { fieldAdoptions: 0, fieldUpdates: 0, fieldReviews: 0, newCandidates: 0, retirementReviews: 0, replacementReviews: 0 };
  for (const entry of entries) {
    counts[entry.status]++;
    for (const field of Object.values(entry.fields)) {
      if (field.action === 'supplier-managed-candidate') estimatedChanges.fieldAdoptions++;
      if (field.action === 'propose-update') estimatedChanges.fieldUpdates++;
      if (field.action === 'review') estimatedChanges.fieldReviews++;
    }
    if (entry.status === 'new-candidate') estimatedChanges.newCandidates++;
    if (entry.approvals.includes('retirement')) estimatedChanges.retirementReviews++;
    if (entry.approvals.includes('replacement-review')) estimatedChanges.replacementReviews++;
  }
  return {
    version: 1 as const, manufacturerId: options.manufacturerId, references, entries,
    baseline: fingerprint(references, options.manufacturerId, snapshot),
    summary: {
      requested: references.length, returned, matched, duplicateInputs: input.length - references.length,
      cataloguePopulation: snapshot.coveragePopulation,
      requestedCoverage: returned / references.length,
      catalogueCoverage: snapshot.coveragePopulation ? matched / snapshot.coveragePopulation : null,
      plannedRequests: stats.planned, attemptedRequests: stats.attempted,
      stopReason: stats.stopReason,
      complete: !stats.stopReason && counts.unavailable === 0 && counts.unreturned === 0 && counts['not-attempted'] === 0,
      counts, estimatedChanges,
      storage: {
        sampleProducts: measured.length, sampleBytes,
        projectedCatalogueJsonBytes: measured.length ? Math.ceil(sampleBytes / measured.length * snapshot.coveragePopulation) : null,
      },
    },
  };
}

export function assertFreshPreview(preview: ReturnType<typeof makePreview>, current: PreviewSnapshot): void {
  if (preview.version !== 1 || !preview.summary.complete) throw new Error('INCOMPLETE_PREVIEW');
  if (preview.baseline !== fingerprint(preview.references, preview.manufacturerId, current)) throw new Error('STALE_PREVIEW');
}

interface PreviewClient {
  getProducts(references: readonly string[], signal?: AbortSignal): Promise<SupplierProductDetail[]>;
}

export async function runPreview(
  input: readonly string[],
  client: PreviewClient,
  readSnapshot: (references: readonly string[]) => Promise<PreviewSnapshot>,
  options: PreviewOptions,
) {
  const references = scope(input);
  const batchSize = options.batchSize ?? 5;
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > maxBatchSize) throw new Error('INVALID_PREVIEW_SCOPE');
  const pending = new Set(references);
  const stats: RunStats = { planned: Math.ceil(references.length / batchSize), attempted: 0, pending, failures: new Map(), stopReason: null };
  const products: SupplierProductDetail[] = [];
  for (let offset = 0; offset < references.length; offset += batchSize) {
    if (options.signal?.aborted) { stats.stopReason = 'cancelled'; break; }
    const batch = references.slice(offset, offset + batchSize);
    batch.forEach(ref => pending.delete(ref));
    stats.attempted++;
    try {
      const response = await client.getProducts(batch, options.signal);
      if (options.signal?.aborted) throw new SupplierApiError('CANCELLED');
      if (response.some(product => !batch.includes(product.manufacturerPartNumber))) throw new SupplierApiError('INVALID_RESPONSE');
      products.push(...response);
    } catch (error) {
      const status = error instanceof SupplierApiError ? error.status : undefined;
      if (options.signal?.aborted) stats.stopReason = 'cancelled';
      else if (error instanceof SupplierApiError && error.code === 'BUDGET_EXHAUSTED') stats.stopReason = 'allowance-spent';
      else if (status === 429) stats.stopReason = 'rate-limited';
      else if (status === 401 || status === 403) stats.stopReason = 'access-denied';
      const duplicate = error instanceof SupplierApiError && error.reason === 'DUPLICATE_REFERENCE';
      const failure = stats.stopReason ?? (duplicate ? 'duplicate-response' : 'request-failed');
      batch.forEach(ref => stats.failures.set(ref, failure));
      if (stats.stopReason) break;
    }
    options.onProgress?.(stats.attempted, stats.planned);
  }
  if (options.signal?.aborted) stats.stopReason = 'cancelled';
  const snapshot = await readSnapshot(references);
  options.onEvidence?.(products);
  return makePreview(input, products, snapshot, options, stats);
}
