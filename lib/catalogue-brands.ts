/**
 * Reviewed manufacturer spellings. Stored rows are never rewritten: these aliases only affect how brands
 * are grouped, filtered and shown. Add a spelling here after checking it refers to the same manufacturer.
 */
const reviewed: Record<string, readonly string[]> = {
  'Schneider Electric': ['Schneider Electric', 'schneider electric'],
  'NHP': ['NHP', 'nhp'],
  'IPD': ['IPD', 'ipd'],
  'Internal': ['Internal', 'internal'],
  'Chadwick': ['Chadwick', 'chadwick'],
  'Colterlec': ['Colterlec', 'colterlec'],
  'Socomec': ['Socomec', 'socomec'],
  'Mercs': ['Mercs', 'mercs'],
  'Carlo Gavazzi': ['Carlo Gavazzi', 'carlo gavazzi'],
  'Generic': ['Generic', 'generic'],
};

const names = new Map(Object.entries(reviewed).flatMap(([name, spellings]) => spellings.map(spelling => [spelling, name])));

/** Approved local brand marks, 32px display size. Only manufacturers with a reviewed asset appear here. */
const assets: Record<string, { src: string; width: number; height: number }> = {
  'Schneider Electric': { src: '/brands/schneider-electric.webp', width: 32, height: 32 },
  'NHP': { src: '/brands/nhp.svg', width: 32, height: 32 },
};

/** Only a reviewed spelling resolves. Anything else gets a text label, never a guessed logo. */
export function brandAsset(stored: string | null | undefined) {
  const name = stored ? names.get(stored) : undefined;
  return name ? assets[name] ?? null : null;
}

export const schneiderManufacturer = { manufacturerKey: 'schneider-electric', verifiedNames: reviewed['Schneider Electric'] };

export function brandName(stored: string | null | undefined): string | null {
  return stored ? names.get(stored) ?? stored : null;
}

export function spellingsFor(name: string): string[] {
  return [...(reviewed[name] ?? [name])].sort();
}

export interface BrandCount {
  brand: string | null;
  count: number;
}

export interface BrandGroup {
  name: string | null;
  count: number;
  spellings: BrandCount[];
}

/** Largest groups first; rows without a brand last. */
export function groupBrands(rows: readonly BrandCount[]): BrandGroup[] {
  const groups = new Map<string | null, BrandGroup>();
  for (const row of rows) {
    const name = brandName(row.brand);
    const group = groups.get(name) ?? { name, count: 0, spellings: [] };
    group.count += row.count;
    group.spellings.push(row);
    groups.set(name, group);
  }
  for (const group of groups.values()) group.spellings.sort((a, b) => ((a.brand ?? '') < (b.brand ?? '') ? -1 : 1));
  return [...groups.values()].sort((a, b) => Number(a.name === null) - Number(b.name === null) || b.count - a.count);
}
