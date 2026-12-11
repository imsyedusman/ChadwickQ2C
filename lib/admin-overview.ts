import prisma from '@/lib/prisma';
import { groupBrands } from '@/lib/catalogue-brands';
import { groupImports } from '@/lib/import-history';

export async function readTeam() {
  const [users, admins] = await Promise.all([
    prisma.user.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.user.count({ where: { status: 'ACTIVE', role: { name: 'ADMIN' } } }),
  ]);
  const count = (status: string) => users.find(row => row.status === status)?._count._all ?? 0;
  return { active: count('ACTIVE'), disabled: count('DISABLED'), admins };
}

export async function readCatalogue() {
  const brands = await prisma.catalogItem.groupBy({ by: ['brand'], _count: { _all: true } });
  return {
    products: brands.reduce((total, row) => total + row._count._all, 0),
    // Reviewed spellings count once.
    brands: groupBrands(brands.map(row => ({ brand: row.brand, count: row._count._all }))).filter(group => group.name !== null).length,
  };
}

export async function readCosting() {
  return prisma.settings.findUnique({
    where: { id: 'global' },
    select: { labourRate: true, targetMarginPct: true, overheadPct: true, updatedAt: true },
  });
}

export async function readTemplates() {
  const templates = await prisma.template.findMany({ select: { name: true, isDefault: true } });
  return { total: templates.length, defaultName: templates.find(template => template.isDefault)?.name ?? null };
}

/** Reports only whether a token exists. The token itself never leaves this function. */
export async function readPipedrive() {
  const settings = await prisma.settings.findUnique({ where: { id: 'global' }, select: { pipedriveToken: true } });
  return { configured: Boolean(settings?.pipedriveToken || process.env.PIPEDRIVE_API_TOKEN) };
}

export async function readImports() {
  const records = await prisma.catalogImport.findMany({
    take: 500,
    orderBy: { timestamp: 'desc' },
    include: { user: { select: { name: true, email: true } } },
  });
  return groupImports(records).slice(0, 5);
}

export async function readActivity() {
  const logs = await prisma.auditLog.findMany({
    take: 6,
    orderBy: { timestamp: 'desc' },
    select: { id: true, userId: true, action: true, entity: true, timestamp: true },
  });
  // AuditLog has no user relation, so names are looked up separately.
  const ids = [...new Set(logs.flatMap(log => (log.userId ? [log.userId] : [])))];
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } });
  return logs.map(log => {
    const user = users.find(candidate => candidate.id === log.userId);
    return { ...log, actor: user?.name || user?.email || 'System' };
  });
}

type Result<T> = T extends () => Promise<infer R> ? R | null : never;

export interface AdminOverviewData {
  team: Result<typeof readTeam>;
  catalogue: Result<typeof readCatalogue>;
  /** `undefined` means the query failed; `null` means no settings have been saved. */
  costing: Awaited<ReturnType<typeof readCosting>> | undefined;
  templates: Result<typeof readTemplates>;
  pipedrive: Result<typeof readPipedrive>;
  imports: Result<typeof readImports>;
  activity: Result<typeof readActivity>;
}

export async function loadAdminOverview(): Promise<AdminOverviewData> {
  const settle = async <T,>(name: string, read: () => Promise<T>, fallback: null | undefined = null) => {
    try {
      return await read();
    } catch (error) {
      console.error('Admin overview could not read ' + name, error);
      return fallback as T | null;
    }
  };
  const [team, catalogue, costing, templates, pipedrive, imports, activity] = await Promise.all([
    settle('users', readTeam),
    settle('catalogue', readCatalogue),
    settle('costing defaults', readCosting, undefined),
    settle('templates', readTemplates),
    settle('Pipedrive settings', readPipedrive),
    settle('catalogue imports', readImports),
    settle('audit log', readActivity),
  ]);
  return { team, catalogue, costing: costing as AdminOverviewData['costing'], templates, pipedrive, imports, activity };
}
