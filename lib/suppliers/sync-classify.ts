import { isDeepStrictEqual } from 'node:util';
import { metadataGroups, type MetadataGroup } from './sync-metadata';
import type { makePreview } from './reconciliation';

type Preview = ReturnType<typeof makePreview>;
type Entry = Preview['entries'][number];

export type ReviewKind = 'NEW_PRODUCT' | 'METADATA' | 'TEXT' | 'LIFECYCLE' | 'IDENTITY' | 'PRICE';
export interface Review { kind: ReviewKind; reference: string; detail: string }
export interface Choice { reference: string; groups: MetadataGroup[]; name?: string; description?: string }

/** Relationships that make an estimator act. Optional accessories are stored as metadata, not queued. */
const discoveryKinds = new Set(['replacement', 'followup', 'mandatory']);
const identityProblems: Partial<Record<Entry['status'], string>> = {
  duplicate: 'Schneider listed this reference more than once.',
  ambiguous: 'More than one catalogue product or saved link could be this reference.',
  'unverified-manufacturer': 'The returned manufacturer name is not a reviewed Schneider alias.',
  'new-candidate': 'The catalogue row is not recognised as a Schneider product.',
};
const plain = (value: string | null) => (value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const jsonCopy = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;

/**
 * Splits one batch preview into routine changes and genuine exceptions. Routine means a matched product's supplier
 * evidence, or an update to text that already follows the manufacturer. Text that differs is never adopted here.
 */
export function classifyPreview(
  preview: Preview,
  evidence: readonly { reference: string; groups: Record<MetadataGroup, unknown> }[],
  inCatalogue: ReadonlySet<string>,
) {
  const choices: Choice[] = [];
  const reviews: Review[] = [];
  for (const entry of preview.entries) {
    const { reference } = entry;
    const identity = identityProblems[entry.status];
    if (identity) reviews.push({ kind: 'IDENTITY', reference, detail: identity });
    if (entry.status !== 'matched') continue;

    const stored = (entry.sourceMetadata ?? {}) as Partial<Record<MetadataGroup, unknown>>;
    const offered = evidence.find(item => item.reference === reference)?.groups;
    const choice: Choice = { reference, groups: metadataGroups.filter(group => {
      const value = offered?.[group];
      return value != null && typeof value === 'object' && Object.keys(value).length > 0 && !isDeepStrictEqual(jsonCopy(value), stored[group]);
    }) };

    const differences: string[] = [];
    for (const [field, key, label] of [['NAME', 'name', 'Manufacturer name'], ['DESCRIPTION', 'description', 'Description']] as const) {
      const comparison = entry.fields[field];
      if (!comparison) continue;
      const upstream = comparison.upstreamChoices ?? (comparison.upstream ? [comparison.upstream] : []);
      if (comparison.action === 'propose-update') choice[key] = 'use:0';
      else if (comparison.action === 'review' && !upstream.some(value => plain(value) === plain(comparison.current))) {
        differences.push(`${label}: catalogue “${comparison.current ?? 'none'}”, Schneider “${upstream.join('” or “') || 'none'}”`);
      }
    }
    if (differences.length) reviews.push({ kind: 'TEXT', reference, detail: differences.join('. ') });

    if (entry.currentLifecycle !== 'DISCONTINUED' && (entry.lifecycle === 'DISCONTINUED' || entry.replacements.length)) {
      const successors = entry.replacements.map(item => item.targetReference).join(', ');
      reviews.push({ kind: 'LIFECYCLE', reference, detail: [entry.lifecycle === 'DISCONTINUED' ? 'Reported discontinued' : 'Replacement listed', successors].filter(Boolean).join(': ') });
    }
    if (choice.groups.length || choice.name || choice.description) choices.push(choice);
  }
  return { choices, reviews };
}

/** Products Schneider names that the catalogue does not hold: the supported form of discovery. */
export function discoveries(
  products: readonly { manufacturerPartNumber: string; relationships: { kind: string; targetReference: string }[] }[],
  inCatalogue: ReadonlySet<string>,
): Review[] {
  return products.flatMap(product => product.relationships
    .filter(item => discoveryKinds.has(item.kind) && !inCatalogue.has(item.targetReference))
    .map((item): Review => ({ kind: 'NEW_PRODUCT', reference: item.targetReference, detail: `Named by ${product.manufacturerPartNumber} as ${item.kind}` })));
}
