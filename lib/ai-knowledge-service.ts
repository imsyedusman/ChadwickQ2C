import prisma from './prisma';

if (typeof window !== 'undefined') {
  throw new Error('lib/ai-knowledge-service.ts is server-only and cannot be imported in client components.');
}

export type KnowledgeCategory = 'australian_standard' | 'manufacturer_doc' | 'chadwick_rule';

export const VALID_KNOWLEDGE_CATEGORIES = new Set<KnowledgeCategory>([
  'australian_standard',
  'manufacturer_doc',
  'chadwick_rule',
]);

export interface KnowledgeEntry {
  id: string;
  title: string;
  category: KnowledgeCategory;
  referenceCode: string;
  summary: string;
  active: boolean;
  updatedAt: string;
}

const DEFAULT_KNOWLEDGE_ENTRIES: KnowledgeEntry[] = [
  {
    id: 'kb-chadwick-uplift',
    title: 'Chadwick Custom Sheetmetal Uplift Policy',
    category: 'chadwick_rule',
    referenceCode: 'CHD-EST-001',
    summary: 'Custom 1B sheetmetal enclosures carry a 4.5% sheetmetal uplift; Cubic modular enclosures carry 0% uplift.',
    active: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'kb-chadwick-shipping',
    title: 'Chadwick Transport and Shipping Split Rule',
    category: 'chadwick_rule',
    referenceCode: 'CHD-ENG-004',
    summary: 'Switchboards exceeding 4000mm overall width must specify at least 2 shipping sections for transport and site access.',
    active: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'kb-schneider-nsx',
    title: 'Schneider ComPacT NSX Frame Accessory Pairing',
    category: 'manufacturer_doc',
    referenceCode: 'SE-NSX-ACC',
    summary: 'NSX100-250, NSX400-630 and NS630b-1600 breakers pair with frame matched terminal shields (2 per breaker) and extended rotary handles (1 per breaker) unless overridden.',
    active: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'kb-asnzs-61439',
    title: 'AS/NZS 61439 Low-Voltage Switchgear Assemblies (Licensed Reference)',
    category: 'australian_standard',
    referenceCode: 'AS/NZS 61439',
    summary: 'Reference standard for form of separation, IP rating, rated current and short circuit withstand. AI never verifies compliance; qualified engineering review is required.',
    active: true,
    updatedAt: new Date().toISOString(),
  },
];

let memoryEntries: KnowledgeEntry[] = [...DEFAULT_KNOWLEDGE_ENTRIES];

export async function listKnowledgeEntries(onlyActive = false): Promise<KnowledgeEntry[]> {
  try {
    const rows = await prisma.$queryRaw<
      Array<{
        id: string;
        title: string;
        category: string;
        referenceCode: string;
        summary: string;
        active: boolean;
        updatedAt: Date;
      }>
    >`
      SELECT "id", "title", "category", "referenceCode", "summary", "active", "updatedAt"
      FROM "AiKnowledgeDoc"
      ORDER BY "updatedAt" DESC
    `;
    const mapped: KnowledgeEntry[] = rows.map((r) => ({
      id: r.id,
      title: r.title,
      category: (VALID_KNOWLEDGE_CATEGORIES.has(r.category as KnowledgeCategory)
        ? r.category
        : 'chadwick_rule') as KnowledgeCategory,
      referenceCode: r.referenceCode,
      summary: r.summary,
      active: Boolean(r.active),
      updatedAt: new Date(r.updatedAt).toISOString(),
    }));
    const source = mapped.length > 0 ? mapped : memoryEntries;
    return onlyActive ? source.filter((e) => e.active) : source;
  } catch {
    return onlyActive ? memoryEntries.filter((e) => e.active) : [...memoryEntries];
  }
}

export async function createKnowledgeEntry(input: {
  title: string;
  category: KnowledgeCategory;
  referenceCode: string;
  summary: string;
}): Promise<KnowledgeEntry> {
  const entry: KnowledgeEntry = {
    id: `kb-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    title: input.title.trim().slice(0, 160),
    category: input.category,
    referenceCode: input.referenceCode.trim().slice(0, 64),
    summary: input.summary.trim().slice(0, 1200),
    active: true,
    updatedAt: new Date().toISOString(),
  };

  memoryEntries = [entry, ...memoryEntries];

  try {
    await prisma.$executeRaw`
      INSERT INTO "AiKnowledgeDoc" ("id", "title", "category", "referenceCode", "summary", "active", "updatedAt")
      VALUES (${entry.id}, ${entry.title}, ${entry.category}, ${entry.referenceCode}, ${entry.summary}, true, NOW())
    `;
  } catch {
    // Fallback to in-memory store until migration is applied
  }

  return entry;
}

export async function deleteKnowledgeEntry(id: string): Promise<void> {
  memoryEntries = memoryEntries.filter((e) => e.id !== id);
  try {
    await prisma.$executeRaw`DELETE FROM "AiKnowledgeDoc" WHERE "id" = ${id}`;
  } catch {
    // Ignore when table is not migrated yet
  }
}
