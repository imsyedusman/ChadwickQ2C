import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/api-auth';
import { toAuditView } from '@/lib/audit-view';
import { groupImports } from '@/lib/import-history';

export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;
  try {
    const [imports, logs] = await Promise.all([
      prisma.catalogImport.findMany({ take: 500, orderBy: { timestamp: 'desc' }, include: { user: { select: { name: true, email: true } } } }),
      prisma.auditLog.findMany({ where: { entity: 'CATALOGUE' }, take: 50, orderBy: { timestamp: 'desc' } }),
    ]);
    const users = await prisma.user.findMany({
      where: { id: { in: logs.flatMap(log => (log.userId ? [log.userId] : [])) } },
      select: { id: true, name: true, email: true, role: { select: { name: true } } },
    });
    return NextResponse.json({ imports: groupImports(imports), activity: logs.map(log => toAuditView(log, users)) });
  } catch (error) {
    console.error('Failed to load catalogue history', error);
    return NextResponse.json({ error: 'Failed to load history' }, { status: 500 });
  }
}
