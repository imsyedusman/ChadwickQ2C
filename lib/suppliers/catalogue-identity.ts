import type { Prisma } from '@prisma/client';

interface ProductIdentity {
  manufacturerId: string;
  partNumber: string;
}

interface CatalogueCandidate {
  id: string;
  brand: string | null;
  partNumber: string | null;
}

type CatalogueMatch =
  | { status: 'matched'; catalogueId: string }
  | { status: 'unmatched' }
  | { status: 'ambiguous' | 'review'; catalogueIds: string[] };

export function matchCatalogueItem(
  identity: ProductIdentity,
  candidates: readonly CatalogueCandidate[],
  aliases: ReadonlyMap<string, string>,
): CatalogueMatch {
  if (identity.partNumber.trim().length === 0) return { status: 'unmatched' };

  const matches: string[] = [];
  const unmapped: string[] = [];
  for (const candidate of candidates) {
    if (candidate.partNumber !== identity.partNumber) continue;
    const manufacturerId = candidate.brand === null ? undefined : aliases.get(candidate.brand);
    if (manufacturerId === identity.manufacturerId) matches.push(candidate.id);
    else if (manufacturerId === undefined) unmapped.push(candidate.id);
  }

  if (matches.length > 1) return { status: 'ambiguous', catalogueIds: matches.sort() };
  if (unmapped.length > 0) return { status: 'review', catalogueIds: [...matches, ...unmapped].sort() };
  if (matches.length === 1) return { status: 'matched', catalogueId: matches[0] };
  return { status: 'unmatched' };
}

export async function findCatalogueMatch(
  db: Pick<Prisma.TransactionClient, 'catalogItem' | 'manufacturerAlias'>,
  identity: ProductIdentity,
): Promise<CatalogueMatch> {
  const candidates = await db.catalogItem.findMany({
    where: { partNumber: identity.partNumber },
    select: { id: true, brand: true, partNumber: true },
  });
  const brands = [...new Set(candidates.flatMap(({ brand }) => brand === null ? [] : [brand]))];
  const aliases = brands.length ? await db.manufacturerAlias.findMany({
    where: { alias: { in: brands } },
    select: { alias: true, manufacturerId: true },
  }) : [];
  return matchCatalogueItem(identity, candidates, new Map(aliases.map(alias => [alias.alias, alias.manufacturerId])));
}

type TextPolicy =
  | { mode: 'OVERRIDE'; overrideValue: string | null }
  | { mode: 'MANUFACTURER'; overrideValue: string | null };

interface ResolvedText {
  value: string | null;
  source: 'legacy' | 'override' | 'manufacturer';
  needsReview: boolean;
}

function comparisonText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function resolveCatalogueText(
  legacy: string | null,
  manufacturer: string | null,
  policy?: TextPolicy | null,
): ResolvedText {
  if (policy?.mode === 'OVERRIDE' && policy.overrideValue !== null) {
    return { value: policy.overrideValue, source: 'override', needsReview: false };
  }
  if (policy?.mode === 'MANUFACTURER' && manufacturer?.trim()) {
    return { value: manufacturer, source: 'manufacturer', needsReview: false };
  }
  const needsReview = !policy && Boolean(manufacturer?.trim())
    && comparisonText(legacy ?? '') !== comparisonText(manufacturer ?? '');
  return { value: legacy, source: 'legacy', needsReview };
}
